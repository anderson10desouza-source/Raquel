import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  saveAdminLicense,
  saveAdminPasswordHash,
  saveVendorPasswordHash,
  timingSafeStringMatch,
  updatePublicStoreState,
  upsertStaffRole,
  verifyPasswordScrypt,
  verifyReleaseKeyAndUnlock,
  verifySupabaseAccessToken,
} from './server/db.ts';
import { ADMIN_EMAIL, ADMIN_NAME, type UserRole } from './src/data/menuData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_ADMIN_EMAIL = ADMIN_EMAIL.toLowerCase();
const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface SessionPayload {
  role: 'vendedor' | 'administrador';
  name: string;
  identifier: string;
  exp: number;
}

interface AuthedRequest extends Request {
  session?: SessionPayload;
}

function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + SESSION_TTL_MS,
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

function requireStaff(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Acesso não autorizado. Faça login primeiro.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Entre novamente.' });
    return;
  }
  req.session = session;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireStaff(req, res, () => {
    if (req.session?.role !== 'administrador') {
      res.status(403).json({ error: 'Acesso permitido somente ao Administrador.' });
      return;
    }
    next();
  });
}

async function startServer() {
  const app = express();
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

      const token = signSessionToken({
        role: 'vendedor',
        name: 'Vendedor',
        identifier: 'painel-vendedor',
      });

      res.json({
        token,
        role: 'vendedor' as UserRole,
        name: 'Vendedor',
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

  // Server-side Supabase Auth email/password login (no browser Supabase client required)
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
            'Senha do Administrador ainda não configurada. Entre com seu e-mail Supabase ou configure ADMIN_PANEL_PASSWORD nos Secrets.',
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

  // Admin-only: create or update vendor panel password hash (always allowed for Admin)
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

  // Admin-only: clear custom vendor password override so VENDOR_PANEL_PASSWORD env secret applies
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

  // Private store metrics & key (staff only)
  app.get('/api/store/private', requireStaff, async (_req: AuthedRequest, res: Response) => {
    try {
      const priv = await getPrivateStoreState();
      res.json(priv);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao carregar dados do painel.',
      });
    }
  });

  // Update public store flags (staff only)
  app.patch('/api/store/public', requireStaff, async (req: AuthedRequest, res: Response) => {
    try {
      const updated = await updatePublicStoreState({
        storeOpen: typeof req.body?.storeOpen === 'boolean' ? req.body.storeOpen : undefined,
        isLocked: typeof req.body?.isLocked === 'boolean' ? req.body.isLocked : undefined,
        pausedIds: Array.isArray(req.body?.pausedIds) ? req.body.pausedIds : undefined,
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

  // Staff: reset daily orders count, revenue, and order list
  app.post('/api/store/reset-metrics', requireStaff, async (_req: AuthedRequest, res: Response) => {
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
