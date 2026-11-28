import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import {
  advanceOrderStatus,
  clearAdminLicenseKeyOverride,
  clearVendorStoredHash,
  createOrder,
  createSupabaseAuthClient,
  deleteStaffRole,
  findStaffRoleByEmail,
  getAdminStoredHash,
  getPrivateStoreState,
  getPublicStoreState,
  getSupabasePublicConfig,
  hasDbLicenseKeyOverride,
  isSupabaseConfigured,
  isSupabaseTablesReady,
  listOrders,
  listStaffRoles,
  resetStoreMetricsAndOrders,
  resolveSupabaseSecretKey,
  saveAdminLicense,
  saveAdminPasswordHash,
  saveVendorPasswordHash,
  timingSafeStringMatch,
  updatePublicStoreState,
  upsertStaffRole,
  verifyPasswordScrypt,
  verifyReleaseKeyAndUnlock,
  verifySupabaseAccessToken,
} from './db.ts';
import { ADMIN_EMAIL, ADMIN_NAME, parseDateTimeBR, type UserRole } from '../src/data/menuData.ts';

const ROOT_ADMIN_EMAIL = ADMIN_EMAIL.toLowerCase();
const STAFF_COOKIE_NAME = 'raquel_staff_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_VENDOR_SESSION_TTL_MS = 45 * 24 * 60 * 60 * 1000;

function resolveSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const supabaseKey = resolveSupabaseSecretKey();
  if (supabaseKey) {
    return crypto
      .createHmac('sha256', supabaseKey)
      .update('raquel-hamburgueria-session-v1')
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();

export interface SessionPayload {
  role: 'vendedor' | 'administrador';
  name: string;
  identifier: string;
  keyVersion?: string;
  exp: number;
}

export interface AuthedRequest extends Request {
  session?: SessionPayload;
  authSource?: 'bearer' | 'cookie';
}

function computeReleaseKeyVersion(rawKey: string): string {
  const normalized = rawKey.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized) return '';
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

function signSessionToken(
  payload: Omit<SessionPayload, 'exp'>,
  ttlMs: number = SESSION_TTL_MS,
): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    if (parsed.role !== 'vendedor' && parsed.role !== 'administrador') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isSecureRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || forwardedProto === 'https' || Boolean(process.env.VERCEL);
}

function appendSetCookie(res: Response, cookieValue: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieValue);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookieValue]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieValue]);
  }
}

function setStaffSessionCookie(
  req: Request,
  res: Response,
  token: string,
  ttlMs: number = SESSION_TTL_MS,
): void {
  const maxAgeSec = Math.max(60, Math.floor(ttlMs / 1000));
  const secure = isSecureRequest(req);
  const attrs = [
    `${STAFF_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
    secure ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax',
  ];
  appendSetCookie(res, attrs.join('; '));
}

function clearStaffSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const attrs = [
    `${STAFF_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    secure ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax',
  ];
  appendSetCookie(res, attrs.join('; '));
}

function extractSessionToken(req: Request): {
  token: string | null;
  source: 'bearer' | 'cookie' | null;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) {
      return { token: bearer, source: 'bearer' };
    }
  }
  const cookies = parseCookies(req);
  const cookieToken = cookies[STAFF_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

function isSafeCookieMutationRequest(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw === 'XMLHttpRequest') {
    return true;
  }
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!originHeader || !hostHeader) {
    return false;
  }
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    return originHost === hostHeader;
  } catch {
    return false;
  }
}

async function validateLiveSession(
  session: SessionPayload,
): Promise<{ valid: boolean; reason?: string }> {
  if (session.role !== 'vendedor') {
    return { valid: true };
  }
  const [priv, pub] = await Promise.all([getPrivateStoreState(), getPublicStoreState()]);
  const expectedVersion = computeReleaseKeyVersion(priv.currentKey || '');
  const parsedExpiry = parseDateTimeBR(pub.expiryDate);
  const isExpired = parsedExpiry ? Date.now() > parsedExpiry.getTime() : false;
  if (
    pub.isLocked ||
    isExpired ||
    !expectedVersion ||
    !session.keyVersion ||
    session.keyVersion !== expectedVersion
  ) {
    return {
      valid: false,
      reason: isExpired
        ? `Sessão expirada: licença vencida em ${pub.expiryDate}. Solicite a nova senha ao Administrador ${ADMIN_NAME}.`
        : `Sessão expirada. Informe a senha de liberação vigente do Administrador ${ADMIN_NAME}.`,
    };
  }
  return { valid: true };
}

async function requireStaff(req: AuthedRequest, res: Response, next: NextFunction) {
  const { token, source } = extractSessionToken(req);
  if (!token || !source) {
    res.status(401).json({ error: 'Acesso não autorizado. Faça login primeiro.' });
    return;
  }
  if (source === 'cookie' && !isSafeCookieMutationRequest(req)) {
    res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    return;
  }

  const session = verifySessionToken(token);
  if (!session) {
    if (source === 'cookie') {
      clearStaffSessionCookie(req, res);
    }
    res.status(401).json({ error: 'Sessão expirada ou inválida. Entre novamente.' });
    return;
  }

  try {
    const check = await validateLiveSession(session);
    if (!check.valid) {
      if (source === 'cookie') {
        clearStaffSessionCookie(req, res);
      }
      res.status(401).json({
        error:
          check.reason ||
          `Sessão expirada. Informe a senha de liberação vigente do Administrador ${ADMIN_NAME}.`,
      });
      return;
    }
  } catch {
    res.status(500).json({ error: 'Erro ao verificar sessão ativa.' });
    return;
  }

  req.session = session;
  req.authSource = source;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  void requireStaff(req, res, () => {
    if (req.session?.role !== 'administrador') {
      res.status(403).json({ error: 'Acesso permitido somente ao Administrador.' });
      return;
    }
    next();
  });
}

function translateServerSupabaseAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos.';
  }
  if (lower.includes('email not confirmed')) {
    return 'E-mail ainda não confirmado. Verifique o link enviado para sua caixa de entrada.';
  }
  if (lower.includes('user already registered')) {
    return 'Este e-mail já possui conta no Supabase. Use "Entrar" ou recupere a senha.';
  }
  if (lower.includes('password should be at least')) {
    return 'A senha deve ter pelo menos 6 caracteres.';
  }
  if (lower.includes('invalid format') || lower.includes('unable to validate email')) {
    return 'Informe um endereço de e-mail válido.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
  }
  return message || 'Não foi possível concluir a autenticação no Supabase.';
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // If running behind Vercel @vercel/node where req.body may already be parsed,
  // mark _body = true so express.json() does not attempt to re-read the drained stream.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const r = req as Request & { _body?: boolean };
    if (r.body !== undefined && typeof r.body === 'object' && r.body !== null) {
      r._body = true;
    }
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  // Auth status (safe non-secret flags only)
  app.get('/api/auth/status', async (_req: Request, res: Response) => {
    try {
      const envAdminPass = (process.env.ADMIN_PANEL_PASSWORD || '').trim();
      const envLicenseKey = (process.env.LICENSE_RELEASE_KEY || '').trim();
      const [priv, dbLicenseKeySet, storedAdminHash, supabaseTablesReady] = await Promise.all([
        getPrivateStoreState(),
        hasDbLicenseKeyOverride(),
        getAdminStoredHash(),
        isSupabaseTablesReady(),
      ]);
      const publicConfig = getSupabasePublicConfig();
      const releaseKeyConfigured = Boolean((priv.currentKey || '').trim());
      res.json({
        supabaseConfigured: isSupabaseConfigured(),
        supabaseTablesReady,
        supabaseUrl: publicConfig.supabaseUrl,
        supabasePublishableKey: publicConfig.supabasePublishableKey,
        adminName: ADMIN_NAME,
        adminEmail: ROOT_ADMIN_EMAIL,
        adminVendorPasswordSet: dbLicenseKeySet,
        vendorPasswordConfigured: releaseKeyConfigured,
        licenseKeyInDb: dbLicenseKeySet,
        envLicenseKeyConfigured: Boolean(envLicenseKey),
        adminPasswordSetInDb: Boolean(storedAdminHash),
        adminPasswordConfigured: Boolean(storedAdminHash || envAdminPass),
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao consultar status de acesso.',
      });
    }
  });

  // Restore persisted session via HttpOnly cookie or Bearer token
  app.get('/api/auth/session', async (req: Request, res: Response) => {
    const { token, source } = extractSessionToken(req);
    if (!token || !source) {
      res.json({ authenticated: false });
      return;
    }
    const session = verifySessionToken(token);
    if (!session) {
      if (source === 'cookie') {
        clearStaffSessionCookie(req, res);
      }
      res.json({ authenticated: false });
      return;
    }

    try {
      const check = await validateLiveSession(session);
      if (!check.valid) {
        if (source === 'cookie') {
          clearStaffSessionCookie(req, res);
        }
        res.json({ authenticated: false });
        return;
      }
      res.json({
        authenticated: true,
        role: session.role,
        name: session.name,
        identifier: session.identifier,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao verificar sessão ativa.' });
    }
  });

  // Sign out and clear HttpOnly session cookie
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearStaffSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Only the authenticated Administrator may create or change the monthly release key
  app.post('/api/auth/vendor-setup', (_req: Request, res: Response) => {
    res.status(403).json({
      error: `Somente o Administrador ${ADMIN_NAME} pode definir a senha de liberação mensal.`,
    });
  });

  // Vendor login uses ONLY the active monthly release key created by Administrator Anderson
  app.post('/api/auth/vendor-login', async (req: Request, res: Response) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (!password || password.length > 64) {
        res.status(400).json({ error: 'Informe a senha de liberação mensal.' });
        return;
      }

      const result = await verifyReleaseKeyAndUnlock(password);
      if (!result.ok) {
        if (result.reason === 'missing') {
          res.status(409).json({
            error: `A senha de liberação mensal ainda não foi criada pelo Administrador ${ADMIN_NAME}.`,
            needsAdminSetup: true,
          });
          return;
        }
        if (result.reason === 'expired') {
          res.status(403).json({
            error: `Licença vencida em ${result.expiryDate}. Solicite ao Administrador ${ADMIN_NAME} a nova senha de liberação mensal.`,
          });
          return;
        }
        res.status(401).json({
          error: `Senha de liberação incorreta. Solicite a senha mensal vigente ao Administrador ${ADMIN_NAME}.`,
        });
        return;
      }

      const priv = await getPrivateStoreState();
      const keyVersion = computeReleaseKeyVersion(priv.currentKey || '');
      const parsedExpiry = parseDateTimeBR(result.expiryDate);
      const ttlMs = parsedExpiry
        ? Math.max(60_000, Math.min(parsedExpiry.getTime() - Date.now(), MAX_VENDOR_SESSION_TTL_MS))
        : 31 * 24 * 60 * 60 * 1000;

      const token = signSessionToken(
        {
          role: 'vendedor',
          name: 'Vendedora Raquel',
          identifier: 'painel-vendedor',
          keyVersion,
        },
        ttlMs,
      );

      setStaffSessionCookie(req, res, token, ttlMs);

      res.json({
        token,
        role: 'vendedor' as UserRole,
        name: 'Vendedora Raquel',
        identifier: 'painel-vendedor',
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'Erro ao validar a senha de liberação mensal.',
      });
    }
  });

  // Admin / authorized staff login verified via Supabase Auth JWT
  app.post('/api/auth/admin-supabase', async (req: Request, res: Response) => {
    try {
      const accessToken =
        typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
      if (!accessToken) {
        res.status(400).json({ error: 'Token de sessão Supabase ausente.' });
        return;
      }

      const verified = await verifySupabaseAccessToken(accessToken);
      const emailLower = verified.email;
      if (!emailLower || !verified.emailVerified) {
        res.status(401).json({
          error: 'E-mail ainda não confirmado no Supabase. Verifique sua caixa de entrada.',
        });
        return;
      }

      let role: 'vendedor' | 'administrador' | null = null;
      let displayName = verified.name || emailLower;

      if (emailLower === ROOT_ADMIN_EMAIL) {
        role = 'administrador';
        displayName = ADMIN_NAME;
      } else {
        const staffEntry = await findStaffRoleByEmail(emailLower);
        if (staffEntry) {
          role = staffEntry.role;
          displayName = staffEntry.name || displayName;
        }
      }

      if (!role) {
        res.status(403).json({
          error: 'Esta conta não está autorizada como equipe.',
        });
        return;
      }

      const token = signSessionToken({
        role,
        name: displayName,
        identifier: emailLower,
      });

      setStaffSessionCookie(req, res, token, SESSION_TTL_MS);

      res.json({
        token,
        role,
        name: displayName,
        email: emailLower,
      });
    } catch {
      res.status(401).json({ error: 'Não foi possível validar o login Supabase no servidor.' });
    }
  });

  // Server-side Supabase Auth email/password login
  app.post('/api/auth/admin-supabase-login', async (req: Request, res: Response) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!email || !email.includes('@') || !password) {
        res.status(400).json({ error: 'Informe e-mail e senha válidos.' });
        return;
      }

      const authClient = createSupabaseAuthClient();
      if (!authClient) {
        res.status(503).json({ error: 'Supabase não configurado no servidor.' });
        return;
      }

      const { data, error } = await authClient.auth.signInWithPassword({ email, password });
      if (error) {
        res.status(401).json({ error: translateServerSupabaseAuthError(error.message) });
        return;
      }

      const accessToken = data.session?.access_token;
      if (!accessToken) {
        res.status(401).json({
          error: 'Sessão não retornada pelo Supabase. Verifique a confirmação do seu e-mail.',
        });
        return;
      }

      const verified = await verifySupabaseAccessToken(accessToken);
      const emailLower = verified.email;
      if (!emailLower || !verified.emailVerified) {
        res.status(401).json({
          error: 'E-mail ainda não confirmado no Supabase. Verifique sua caixa de entrada.',
        });
        return;
      }

      let role: 'vendedor' | 'administrador' | null = null;
      let displayName = verified.name || emailLower;
      if (emailLower === ROOT_ADMIN_EMAIL) {
        role = 'administrador';
        displayName = ADMIN_NAME;
      } else {
        const staffEntry = await findStaffRoleByEmail(emailLower);
        if (staffEntry) {
          role = staffEntry.role;
          displayName = staffEntry.name || displayName;
        }
      }

      if (!role) {
        res.status(403).json({ error: 'Esta conta não está autorizada como equipe.' });
        return;
      }

      const token = signSessionToken({
        role,
        name: displayName,
        identifier: emailLower,
      });

      setStaffSessionCookie(req, res, token, SESSION_TTL_MS);

      res.json({
        token,
        role,
        name: displayName,
        email: emailLower,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'Erro ao autenticar administrador no Supabase.',
      });
    }
  });

  // Server-side Supabase Auth signup for authorized staff/admin emails
  app.post('/api/auth/admin-supabase-signup', async (req: Request, res: Response) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const redirectTo =
        typeof req.body?.redirectTo === 'string' && req.body.redirectTo.startsWith('http')
          ? req.body.redirectTo
          : undefined;

      if (!email || !email.includes('@') || password.length < 6 || password.length > 72) {
        res.status(400).json({ error: 'Informe um e-mail válido e senha com no mínimo 6 caracteres.' });
        return;
      }

      const authorizedEntry =
        email === ROOT_ADMIN_EMAIL
          ? { role: 'administrador' as const, name: ADMIN_NAME }
          : await findStaffRoleByEmail(email);
      if (!authorizedEntry) {
        res.status(403).json({ error: 'Este e-mail não está autorizado como equipe.' });
        return;
      }

      const authClient = createSupabaseAuthClient();
      if (!authClient) {
        res.status(503).json({ error: 'Supabase não configurado no servidor.' });
        return;
      }

      const { data, error } = await authClient.auth.signUp({
        email,
        password,
        options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
      });

      if (error) {
        res.status(400).json({ error: translateServerSupabaseAuthError(error.message) });
        return;
      }

      if (data.session?.access_token) {
        const verified = await verifySupabaseAccessToken(data.session.access_token);
        const token = signSessionToken({
          role: authorizedEntry.role,
          name: verified.name || authorizedEntry.name || email,
          identifier: email,
        });
        setStaffSessionCookie(req, res, token, SESSION_TTL_MS);
        res.json({
          token,
          role: authorizedEntry.role,
          name: verified.name || authorizedEntry.name || email,
          email,
        });
        return;
      }

      res.json({
        needsConfirmation: true,
        message: `Conta criada no Supabase! Enviamos um link de confirmação para ${email}. Confirme na sua caixa de entrada e depois faça login.`,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao criar acesso no Supabase.',
      });
    }
  });

  // Server-side Supabase Auth password reset email
  app.post('/api/auth/admin-supabase-reset', async (req: Request, res: Response) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const redirectTo =
        typeof req.body?.redirectTo === 'string' && req.body.redirectTo.startsWith('http')
          ? req.body.redirectTo
          : undefined;
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
        return;
      }

      const authClient = createSupabaseAuthClient();
      if (!authClient) {
        res.status(503).json({ error: 'Supabase não configurado no servidor.' });
        return;
      }

      const { error } = await authClient.auth.resetPasswordForEmail(
        email,
        redirectTo ? { redirectTo } : undefined,
      );
      if (error) {
        res.status(400).json({ error: translateServerSupabaseAuthError(error.message) });
        return;
      }

      res.json({
        ok: true,
        message: `Enviamos um link de redefinição de senha para ${email}. Verifique sua caixa de entrada.`,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'Erro ao enviar e-mail de redefinição.',
      });
    }
  });

  // One-time first-run Admin bootstrap (active ONLY when neither Supabase hash nor ADMIN_PANEL_PASSWORD is set)
  app.post('/api/auth/admin-bootstrap', async (req: Request, res: Response) => {
    try {
      const envAdminPass = (process.env.ADMIN_PANEL_PASSWORD || '').trim();
      const storedHash = await getAdminStoredHash();
      if (envAdminPass || storedHash) {
        res.status(409).json({
          error: 'A senha do Administrador já está configurada. Use o login normal.',
        });
        return;
      }

      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (password.length < 4 || password.length > 72) {
        res.status(400).json({ error: 'A senha do Administrador deve ter entre 4 e 72 caracteres.' });
        return;
      }

      await saveAdminPasswordHash(password);

      const token = signSessionToken({
        role: 'administrador',
        name: ADMIN_NAME,
        identifier: ROOT_ADMIN_EMAIL,
      });

      setStaffSessionCookie(req, res, token, SESSION_TTL_MS);

      res.json({
        token,
        role: 'administrador' as UserRole,
        name: ADMIN_NAME,
        email: ROOT_ADMIN_EMAIL,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao configurar senha inicial do Administrador.',
      });
    }
  });

  // Admin password login (Admin-saved scrypt hash takes priority over ADMIN_PANEL_PASSWORD env var)
  app.post('/api/auth/admin-login', async (req: Request, res: Response) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (!password || password.length > 72) {
        res.status(400).json({ error: 'Informe a senha do Administrador.' });
        return;
      }

      const storedHash = await getAdminStoredHash();
      const envAdminPass = (process.env.ADMIN_PANEL_PASSWORD || '').trim();
      let valid = false;

      if (storedHash) {
        valid = verifyPasswordScrypt(password, storedHash);
      } else if (envAdminPass) {
        valid = timingSafeStringMatch(password, envAdminPass);
      } else {
        res.status(409).json({
          error:
            'Senha do Administrador ainda não configurada. Crie uma senha inicial agora ou configure ADMIN_PANEL_PASSWORD nos Secrets.',
        });
        return;
      }

      if (!valid) {
        res.status(401).json({ error: 'Senha do Administrador incorreta.' });
        return;
      }

      const token = signSessionToken({
        role: 'administrador',
        name: ADMIN_NAME,
        identifier: ROOT_ADMIN_EMAIL,
      });

      setStaffSessionCookie(req, res, token, SESSION_TTL_MS);

      res.json({
        token,
        role: 'administrador' as UserRole,
        name: ADMIN_NAME,
        email: ROOT_ADMIN_EMAIL,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao validar senha do Administrador.',
      });
    }
  });

  // Admin-only: create or update vendor panel password hash
  app.post('/api/auth/vendor-password', requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (password.length < 4 || password.length > 64) {
        res.status(400).json({ error: 'A senha deve ter entre 4 e 64 caracteres.' });
        return;
      }
      await saveVendorPasswordHash(password);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao atualizar senha do vendedor.',
      });
    }
  });

  // Admin-only: clear custom vendor password override
  app.delete('/api/auth/vendor-password', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      await clearVendorStoredHash();
      const envPass = (process.env.VENDOR_PANEL_PASSWORD || '').trim();
      res.json({ ok: true, vendorPasswordConfigured: Boolean(envPass) });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao restaurar senha do vendedor.',
      });
    }
  });

  // Admin-only: create or update admin password hash stored in Supabase
  app.post('/api/auth/admin-password', requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (password.length < 4 || password.length > 72) {
        res.status(400).json({ error: 'A senha do Administrador deve ter entre 4 e 72 caracteres.' });
        return;
      }
      await saveAdminPasswordHash(password);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao atualizar senha do Administrador.',
      });
    }
  });

  // Public store state
  app.get('/api/store/public', async (_req: Request, res: Response) => {
    try {
      const state = await getPublicStoreState();
      res.json(state);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao carregar status da loja.',
      });
    }
  });

  // Private store metrics & key (currentKey is Admin-only; vendor receives order counts only)
  app.get('/api/store/private', requireStaff, async (req: AuthedRequest, res: Response) => {
    try {
      const priv = await getPrivateStoreState();
      if (req.session?.role !== 'administrador') {
        res.json({
          currentKey: '',
          ordersTodayBase: priv.ordersTodayBase,
          revenueTodayBase: 0,
        });
        return;
      }
      res.json(priv);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao carregar dados do painel.',
      });
    }
  });

  // Update public store flags (vendor may toggle storeOpen; isLocked & pausedIds are Admin-only)
  app.patch('/api/store/public', requireStaff, async (req: AuthedRequest, res: Response) => {
    try {
      const isAdmin = req.session?.role === 'administrador';
      if (
        !isAdmin &&
        (typeof req.body?.isLocked === 'boolean' || Array.isArray(req.body?.pausedIds))
      ) {
        res.status(403).json({
          error: `Acesso permitido somente ao Administrador ${ADMIN_NAME}.`,
        });
        return;
      }

      const updated = await updatePublicStoreState({
        storeOpen: typeof req.body?.storeOpen === 'boolean' ? req.body.storeOpen : undefined,
        isLocked: isAdmin && typeof req.body?.isLocked === 'boolean' ? req.body.isLocked : undefined,
        pausedIds: isAdmin && Array.isArray(req.body?.pausedIds) ? req.body.pausedIds : undefined,
      });
      res.json(updated);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao atualizar estado da loja.',
      });
    }
  });

  // Admin-only: save license key & expiry
  app.put('/api/store/license', requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const newKey = typeof req.body?.currentKey === 'string' ? req.body.currentKey : '';
      const newExpiry = typeof req.body?.expiryDate === 'string' ? req.body.expiryDate : '';
      await saveAdminLicense(newKey, newExpiry);
      const [pub, priv] = await Promise.all([getPublicStoreState(), getPrivateStoreState()]);
      res.json({ public: pub, private: priv });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Dados de licença inválidos.',
      });
    }
  });

  // Admin-only: clear custom license key override in Supabase so LICENSE_RELEASE_KEY Secret applies
  app.delete('/api/store/license-key', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      await clearAdminLicenseKeyOverride();
      const [pub, priv] = await Promise.all([getPublicStoreState(), getPrivateStoreState()]);
      res.json({ ok: true, public: pub, private: priv });
    } catch (error) {
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : 'Erro ao restaurar senha de liberação dos Secrets.',
      });
    }
  });

  // Staff: unlock license with release key
  app.post('/api/store/unlock', requireStaff, async (req: AuthedRequest, res: Response) => {
    try {
      const key = typeof req.body?.key === 'string' ? req.body.key : '';
      const result = await verifyReleaseKeyAndUnlock(key);
      if (!result.ok) {
        if (result.reason === 'missing') {
          res.status(409).json({
            unlocked: false,
            error: `A senha de liberação mensal ainda não foi definida pelo Administrador ${ADMIN_NAME}.`,
          });
          return;
        }
        if (result.reason === 'expired') {
          res.status(403).json({
            unlocked: false,
            error: `Licença vencida em ${result.expiryDate}. Solicite ao Administrador ${ADMIN_NAME} a nova senha de liberação mensal.`,
          });
          return;
        }
        res.status(401).json({
          unlocked: false,
          error: `Senha de liberação incorreta. Solicite a senha vigente ao Administrador ${ADMIN_NAME}.`,
        });
        return;
      }
      const pub = await getPublicStoreState();
      res.json({ unlocked: true, public: pub });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao validar licença.',
      });
    }
  });

  // Admin-only: reset daily orders count, revenue, and order list
  app.post('/api/store/reset-metrics', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      const priv = await resetStoreMetricsAndOrders();
      res.json({ private: priv, orders: [] });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao zerar faturamento e pedidos.',
      });
    }
  });

  // Orders: list (staff only)
  app.get('/api/orders', requireStaff, async (_req: AuthedRequest, res: Response) => {
    try {
      const list = await listOrders();
      res.json({ orders: list });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao carregar pedidos.',
      });
    }
  });

  // Orders: create (public customer checkout)
  app.post('/api/orders', async (req: Request, res: Response) => {
    try {
      const order = await createOrder(req.body);
      res.status(201).json({ order });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Não foi possível registrar o pedido.',
      });
    }
  });

  // Orders: advance status (staff only)
  app.patch(
    '/api/orders/:orderCode/advance',
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const orderCode = decodeURIComponent(String(req.params.orderCode || ''));
        const updated = await advanceOrderStatus(orderCode);
        if (!updated) {
          res.status(404).json({ error: 'Pedido não encontrado.' });
          return;
        }
        res.json({ order: updated });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : 'Erro ao atualizar pedido.',
        });
      }
    },
  );

  // Staff roles (admin only)
  app.get('/api/staff-roles', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      const roles = await listStaffRoles();
      res.json({ staffRoles: roles });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao listar equipe.',
      });
    }
  });

  app.post('/api/staff-roles', requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const role = req.body?.role === 'administrador' ? 'administrador' : 'vendedor';
      if (!email || !email.includes('@') || !name) {
        res.status(400).json({ error: 'Informe nome e e-mail válidos.' });
        return;
      }
      await upsertStaffRole({ email, login: email, name, role });
      const roles = await listStaffRoles();
      res.status(201).json({ staffRoles: roles });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao salvar membro da equipe.',
      });
    }
  });

  app.delete('/api/staff-roles/:email', requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const email = decodeURIComponent(String(req.params.email || ''))
        .trim()
        .toLowerCase();
      if (!email || email === ROOT_ADMIN_EMAIL) {
        res.status(400).json({ error: 'Não é possível remover o administrador principal.' });
        return;
      }
      await deleteStaffRole(email);
      const roles = await listStaffRoles();
      res.json({ staffRoles: roles });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao remover membro da equipe.',
      });
    }
  });

  return app;
}
