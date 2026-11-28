import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import {
  INITIAL_LICENSE,
  INITIAL_ORDERS,
  INITIAL_PAUSED_IDS,
  MENU_ITEMS,
  formatBRL,
  formatDateTimeBR,
  isValidDateTimeBR,
  parseDateTimeBR,
  type DeliveryMode,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type StaffRoleEntry,
} from '../src/data/menuData.ts';

export interface PublicStoreState {
  storeOpen: boolean;
  isLocked: boolean;
  expiryDate: string;
  pausedIds: string[];
  licenseKeyConfigured: boolean;
}

export interface PrivateStoreState {
  currentKey: string;
  ordersTodayBase: number;
  revenueTodayBase: number;
}

export interface CreateOrderInput {
  cart: Record<string, number>;
  customerName: string;
  customerPhone: string;
  deliveryMode: DeliveryMode;
  deliveryAddress: string;
  deliveryNeighborhood: string;
  deliveryReference: string;
  paymentMethod: PaymentMethod;
  changeFor: string;
  orderNotes: string;
}

interface StoreRow {
  id: string;
  store_open: boolean;
  is_locked: boolean;
  expiry_date: string;
  paused_ids: string[] | null;
  current_key: string;
  orders_today_base: number;
  revenue_today_base: number;
}

interface OrderRow {
  id: string;
  order_code: string;
  customer_name: string;
  customer_phone: string;
  delivery_mode: DeliveryMode;
  delivery_address: string;
  delivery_neighborhood: string;
  delivery_reference: string;
  payment_method: PaymentMethod;
  change_for: string;
  order_notes: string;
  status: OrderStatus;
  items_summary: string;
  address_or_note: string;
  total: number;
  created_at_label: string;
  created_at?: string;
}

interface StaffRoleRow {
  email: string;
  login: string;
  name: string;
  role: 'vendedor' | 'administrador';
}

const VALID_MENU_IDS = new Set(MENU_ITEMS.map((item) => item.id));

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function resolveSupabaseUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
}

export function resolveSupabaseSecretKey(): string {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
}

function getSupabaseClient(): SupabaseClient | null {
  const url = resolveSupabaseUrl();
  const secretKey = resolveSupabaseSecretKey();
  if (!url || !secretKey || !url.startsWith('https://')) {
    return null;
  }
  const sig = `${url}|${secretKey.length}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = createClient(url, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedSignature = sig;
  }
  return cachedClient;
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseClient() !== null;
}

let supabaseTablesMissing = false;

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  const msg = (error.message || '').toLowerCase();
  return msg.includes('could not find the table') || msg.includes('does not exist');
}

export async function isSupabaseTablesReady(): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  const { error } = await supabase.from('store_settings').select('id').eq('id', 'main').maybeSingle();
  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      return false;
    }
    return !supabaseTablesMissing;
  }
  supabaseTablesMissing = false;
  return true;
}

// In-memory server fallback used ONLY while SUPABASE_URL / SUPABASE_SECRET_KEY
// are not yet configured in environment secrets, or before supabase/schema.sql is run.
const memoryStore = {
  storeOpen: true,
  isLocked: false,
  expiryDate: INITIAL_LICENSE.expiryDate,
  pausedIds: [...INITIAL_PAUSED_IDS],
  currentKey: INITIAL_LICENSE.currentKey,
  ordersTodayBase: 0,
  revenueTodayBase: 0,
  orders: [...INITIAL_ORDERS],
  vendorPasswordHash: '' as string,
  adminPasswordHash: '' as string,
  staffRoles: [] as StaffRoleEntry[],
};

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeStringMatch(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function mapSupabaseError(error: { code?: string; message?: string }, context: string): Error {
  if (isMissingTableError(error)) {
    return new Error(
      `Tabela ausente no Supabase (${context}). Execute o arquivo supabase/schema.sql no SQL Editor do Supabase.`,
    );
  }
  return new Error(`Falha ao acessar Supabase em ${context}.`);
}

function rowToOrder(row: OrderRow): Order {
  return {
    id: row.order_code || `#${row.id}`,
    customerName: row.customer_name || 'Cliente',
    customerPhone: row.customer_phone || '',
    deliveryMode: row.delivery_mode,
    deliveryAddress: row.delivery_address || '',
    deliveryNeighborhood: row.delivery_neighborhood || '',
    deliveryReference: row.delivery_reference || '',
    paymentMethod: row.payment_method,
    changeFor: row.change_for || '',
    orderNotes: row.order_notes || '',
    status: row.status,
    itemsSummary: row.items_summary,
    addressOrNote: row.address_or_note,
    total: Number(row.total) || 0,
    createdAt: row.created_at_label || 'Agora',
  };
}

async function ensureStoreSettingsRow(supabase: SupabaseClient): Promise<StoreRow | null> {
  const { data, error } = await supabase
    .from('store_settings')
    .select('*')
    .eq('id', 'main')
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      return null;
    }
    throw mapSupabaseError(error, 'store_settings');
  }

  supabaseTablesMissing = false;
  if (data) {
    return data as StoreRow;
  }

  const initialRow: StoreRow = {
    id: 'main',
    store_open: true,
    is_locked: false,
    expiry_date: INITIAL_LICENSE.expiryDate,
    paused_ids: [...INITIAL_PAUSED_IDS],
    current_key: INITIAL_LICENSE.currentKey,
    orders_today_base: 0,
    revenue_today_base: 0,
  };

  const { data: inserted, error: insertError } = await supabase
    .from('store_settings')
    .upsert(initialRow, { onConflict: 'id' })
    .select('*')
    .single();

  if (insertError) {
    if (isMissingTableError(insertError)) {
      supabaseTablesMissing = true;
      return null;
    }
    throw mapSupabaseError(insertError, 'store_settings');
  }

  return inserted as StoreRow;
}

export async function getPublicStoreState(): Promise<PublicStoreState> {
  const envLicenseKey = (process.env.LICENSE_RELEASE_KEY || '').trim();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      storeOpen: memoryStore.storeOpen,
      isLocked: memoryStore.isLocked,
      expiryDate: memoryStore.expiryDate,
      pausedIds: [...memoryStore.pausedIds],
      licenseKeyConfigured: Boolean((memoryStore.currentKey || envLicenseKey).trim()),
    };
  }

  const row = await ensureStoreSettingsRow(supabase);
  if (!row) {
    return {
      storeOpen: memoryStore.storeOpen,
      isLocked: memoryStore.isLocked,
      expiryDate: memoryStore.expiryDate,
      pausedIds: [...memoryStore.pausedIds],
      licenseKeyConfigured: Boolean((memoryStore.currentKey || envLicenseKey).trim()),
    };
  }
  return {
    storeOpen: Boolean(row.store_open),
    isLocked: Boolean(row.is_locked),
    expiryDate: row.expiry_date || INITIAL_LICENSE.expiryDate,
    pausedIds: Array.isArray(row.paused_ids) ? row.paused_ids : [],
    licenseKeyConfigured: Boolean((row.current_key || envLicenseKey).trim()),
  };
}

export async function getPrivateStoreState(): Promise<PrivateStoreState> {
  const envLicenseKey = (process.env.LICENSE_RELEASE_KEY || '').trim();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      currentKey: memoryStore.currentKey || envLicenseKey,
      ordersTodayBase: memoryStore.ordersTodayBase,
      revenueTodayBase: memoryStore.revenueTodayBase,
    };
  }

  const row = await ensureStoreSettingsRow(supabase);
  if (!row) {
    return {
      currentKey: memoryStore.currentKey || envLicenseKey,
      ordersTodayBase: memoryStore.ordersTodayBase,
      revenueTodayBase: memoryStore.revenueTodayBase,
    };
  }
  return {
    currentKey: row.current_key || envLicenseKey,
    ordersTodayBase: Number(row.orders_today_base) || 0,
    revenueTodayBase: Number(row.revenue_today_base) || 0,
  };
}

export async function updatePublicStoreState(patch: {
  storeOpen?: boolean;
  isLocked?: boolean;
  pausedIds?: string[];
}): Promise<PublicStoreState> {
  const cleanPatch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof patch.storeOpen === 'boolean') {
    cleanPatch.store_open = patch.storeOpen;
  }
  if (typeof patch.isLocked === 'boolean') {
    cleanPatch.is_locked = patch.isLocked;
  }
  if (Array.isArray(patch.pausedIds)) {
    const sanitizedIds = patch.pausedIds
      .filter((id): id is string => typeof id === 'string' && VALID_MENU_IDS.has(id))
      .slice(0, 50);
    cleanPatch.paused_ids = sanitizedIds;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    if (typeof cleanPatch.store_open === 'boolean') {
      memoryStore.storeOpen = cleanPatch.store_open;
    }
    if (typeof cleanPatch.is_locked === 'boolean') {
      memoryStore.isLocked = cleanPatch.is_locked;
    }
    if (Array.isArray(cleanPatch.paused_ids)) {
      memoryStore.pausedIds = cleanPatch.paused_ids as string[];
    }
    return getPublicStoreState();
  }

  const row = await ensureStoreSettingsRow(supabase);
  if (!row) {
    if (typeof cleanPatch.store_open === 'boolean') {
      memoryStore.storeOpen = cleanPatch.store_open;
    }
    if (typeof cleanPatch.is_locked === 'boolean') {
      memoryStore.isLocked = cleanPatch.is_locked;
    }
    if (Array.isArray(cleanPatch.paused_ids)) {
      memoryStore.pausedIds = cleanPatch.paused_ids as string[];
    }
    return getPublicStoreState();
  }

  const { error } = await supabase
    .from('store_settings')
    .update(cleanPatch)
    .eq('id', 'main');

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      if (typeof cleanPatch.store_open === 'boolean') {
        memoryStore.storeOpen = cleanPatch.store_open;
      }
      if (typeof cleanPatch.is_locked === 'boolean') {
        memoryStore.isLocked = cleanPatch.is_locked;
      }
      if (Array.isArray(cleanPatch.paused_ids)) {
        memoryStore.pausedIds = cleanPatch.paused_ids as string[];
      }
      return getPublicStoreState();
    }
    throw mapSupabaseError(error, 'store_settings');
  }
  return getPublicStoreState();
}

export async function saveAdminLicense(newKey: string, newExpiry: string): Promise<void> {
  const sanitizedKey = newKey.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
  const trimmedExpiry = newExpiry.trim();
  if (sanitizedKey.length < 4 || !isValidDateTimeBR(trimmedExpiry)) {
    throw new Error('Senha ou data/hora de vencimento inválidas.');
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryStore.currentKey = sanitizedKey;
    memoryStore.expiryDate = trimmedExpiry;
    memoryStore.isLocked = false;
    return;
  }

  const row = await ensureStoreSettingsRow(supabase);
  if (!row) {
    memoryStore.currentKey = sanitizedKey;
    memoryStore.expiryDate = trimmedExpiry;
    memoryStore.isLocked = false;
    return;
  }

  const { error } = await supabase
    .from('store_settings')
    .update({
      current_key: sanitizedKey,
      expiry_date: trimmedExpiry,
      is_locked: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 'main');

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      memoryStore.currentKey = sanitizedKey;
      memoryStore.expiryDate = trimmedExpiry;
      memoryStore.isLocked = false;
      return;
    }
    throw mapSupabaseError(error, 'store_settings');
  }
}

export async function hasDbLicenseKeyOverride(): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return Boolean(memoryStore.currentKey.trim());
  }
  const row = await ensureStoreSettingsRow(supabase);
  if (!row) {
    return Boolean(memoryStore.currentKey.trim());
  }
  return Boolean((row.current_key || '').trim());
}

export async function clearAdminLicenseKeyOverride(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryStore.currentKey = '';
    return;
  }

  const row = await ensureStoreSettingsRow(supabase);
  if (!row) {
    memoryStore.currentKey = '';
    return;
  }

  const { error } = await supabase
    .from('store_settings')
    .update({
      current_key: '',
      updated_at: new Date().toISOString(),
    })
    .eq('id', 'main');

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      memoryStore.currentKey = '';
      return;
    }
    throw mapSupabaseError(error, 'store_settings');
  }
}

export interface ReleaseKeyCheckResult {
  ok: boolean;
  reason?: 'missing' | 'mismatch' | 'expired';
  expiryDate: string;
}

export async function verifyReleaseKeyAndUnlock(
  enteredKey: string,
): Promise<ReleaseKeyCheckResult> {
  const [priv, pub] = await Promise.all([getPrivateStoreState(), getPublicStoreState()]);
  const expectedKey = (priv.currentKey || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!expectedKey) {
    return { ok: false, reason: 'missing', expiryDate: pub.expiryDate };
  }

  const normalized = enteredKey.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized || !timingSafeStringMatch(normalized, expectedKey)) {
    return { ok: false, reason: 'mismatch', expiryDate: pub.expiryDate };
  }

  const parsedExpiry = parseDateTimeBR(pub.expiryDate);
  if (parsedExpiry && Date.now() > parsedExpiry.getTime()) {
    return { ok: false, reason: 'expired', expiryDate: pub.expiryDate };
  }

  if (pub.isLocked) {
    await updatePublicStoreState({ isLocked: false });
  }
  return { ok: true, expiryDate: pub.expiryDate };
}

export async function unlockStoreWithKey(enteredKey: string): Promise<boolean> {
  const result = await verifyReleaseKeyAndUnlock(enteredKey);
  return result.ok;
}

export async function resetStoreMetricsAndOrders(): Promise<PrivateStoreState> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryStore.ordersTodayBase = 0;
    memoryStore.revenueTodayBase = 0;
    memoryStore.orders = [];
    return getPrivateStoreState();
  }

  const row = await ensureStoreSettingsRow(supabase);
  if (!row) {
    memoryStore.ordersTodayBase = 0;
    memoryStore.revenueTodayBase = 0;
    memoryStore.orders = [];
    return getPrivateStoreState();
  }

  const { error: settingsError } = await supabase
    .from('store_settings')
    .update({
      orders_today_base: 0,
      revenue_today_base: 0,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 'main');

  if (settingsError) {
    if (isMissingTableError(settingsError)) {
      supabaseTablesMissing = true;
      memoryStore.ordersTodayBase = 0;
      memoryStore.revenueTodayBase = 0;
      memoryStore.orders = [];
      return getPrivateStoreState();
    }
    throw mapSupabaseError(settingsError, 'store_settings');
  }

  const { error: ordersError } = await supabase.from('orders').delete().neq('id', '');
  if (ordersError) {
    if (isMissingTableError(ordersError)) {
      supabaseTablesMissing = true;
      memoryStore.orders = [];
      return getPrivateStoreState();
    }
    throw mapSupabaseError(ordersError, 'orders');
  }

  return getPrivateStoreState();
}

export async function listOrders(): Promise<Order[]> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return [...memoryStore.orders];
  }

  const { data, error } = await supabase
    .from('orders')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      return [...memoryStore.orders];
    }
    throw mapSupabaseError(error, 'orders');
  }

  return ((data || []) as OrderRow[]).map(rowToOrder);
}

export async function createOrder(input: CreateOrderInput): Promise<Order> {
  const store = await getPublicStoreState();
  const parsedExpiry = parseDateTimeBR(store.expiryDate);
  const expired = parsedExpiry ? Date.now() > parsedExpiry.getTime() : false;
  if (!store.storeOpen || store.isLocked || expired) {
    throw new Error('A loja não está aceitando pedidos no momento.');
  }

  const cleanName = String(input.customerName || '').trim().slice(0, 80);
  const cleanPhone = String(input.customerPhone || '').trim().slice(0, 25);
  const phoneDigits = cleanPhone.replace(/\D/g, '');
  if (cleanName.length < 2) {
    throw new Error('Informe o nome completo do cliente.');
  }
  if (phoneDigits.length < 10) {
    throw new Error('Informe o número do celular com DDD.');
  }

  const deliveryMode: DeliveryMode = input.deliveryMode === 'retirada' ? 'retirada' : 'entrega';
  const cleanAddress =
    deliveryMode === 'entrega'
      ? String(input.deliveryAddress || '').trim().slice(0, 200)
      : 'Retirada no balcão';
  const cleanNeighborhood =
    deliveryMode === 'entrega'
      ? String(input.deliveryNeighborhood || '').trim().slice(0, 100)
      : '';
  const cleanReference = String(input.deliveryReference || '').trim().slice(0, 180);

  if (deliveryMode === 'entrega' && (cleanAddress.length < 3 || cleanNeighborhood.length < 2)) {
    throw new Error('Informe o endereço completo e o bairro para entrega.');
  }

  const paymentMethod: PaymentMethod =
    input.paymentMethod === 'Cartão' || input.paymentMethod === 'Dinheiro'
      ? input.paymentMethod
      : 'Pix';
  const cleanChangeFor =
    paymentMethod === 'Dinheiro' ? String(input.changeFor || '').trim().slice(0, 40) : '';
  const cleanNotes = String(input.orderNotes || '').trim().slice(0, 250);

  // Compute subtotal strictly from authoritative MENU_ITEMS prices on the server
  let total = 0;
  const parts: string[] = [];
  const pausedSet = new Set(store.pausedIds);

  if (input.cart && typeof input.cart === 'object') {
    for (const [itemId, rawQty] of Object.entries(input.cart)) {
      const qty = Math.floor(Number(rawQty));
      if (!Number.isFinite(qty) || qty <= 0 || qty > 50) continue;
      if (pausedSet.has(itemId)) {
        throw new Error('Um ou mais itens selecionados estão pausados no momento.');
      }
      const item = MENU_ITEMS.find((m) => m.id === itemId);
      if (item) {
        const subtotal = item.price * qty;
        total += subtotal;
        parts.push(`${qty}x ${item.name} (${formatBRL(subtotal)})`);
      }
    }
  }

  if (parts.length === 0 || total <= 0 || total > 10000) {
    throw new Error('A sacola está vazia ou contém itens inválidos.');
  }

  const suffix = String(Date.now()).slice(-4);
  const rand = crypto.randomBytes(2).toString('hex');
  const orderCode = `#RQ-${suffix}`;
  const docId = `RQ-${suffix}-${rand}`;
  const itemsSummary = parts.join(' • ').slice(0, 500);
  const addressOrNote =
    deliveryMode === 'entrega'
      ? `${cleanAddress}${cleanNeighborhood ? ` — ${cleanNeighborhood}` : ''}${
          cleanReference ? ` (Ref: ${cleanReference})` : ''
        }`.slice(0, 300)
      : `Retirada no balcão${cleanReference ? ` — ${cleanReference}` : ''}`.slice(0, 300);
  const createdAtLabel = formatDateTimeBR(new Date());

  const newRow: OrderRow = {
    id: docId,
    order_code: orderCode,
    customer_name: cleanName,
    customer_phone: cleanPhone,
    delivery_mode: deliveryMode,
    delivery_address: cleanAddress,
    delivery_neighborhood: cleanNeighborhood,
    delivery_reference: cleanReference,
    payment_method: paymentMethod,
    change_for: cleanChangeFor,
    order_notes: cleanNotes,
    status: 'Novo',
    items_summary: itemsSummary,
    address_or_note: addressOrNote,
    total,
    created_at_label: createdAtLabel,
  };

  const supabase = getSupabaseClient();
  if (!supabase) {
    const order = rowToOrder(newRow);
    memoryStore.orders = [order, ...memoryStore.orders];
    return order;
  }

  const { data, error } = await supabase
    .from('orders')
    .insert({
      ...newRow,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      const order = rowToOrder(newRow);
      memoryStore.orders = [order, ...memoryStore.orders];
      return order;
    }
    throw mapSupabaseError(error, 'orders');
  }

  return rowToOrder(data as OrderRow);
}

export async function advanceOrderStatus(orderCode: string): Promise<Order | null> {
  const cleanCode = orderCode.trim();
  if (!cleanCode) return null;

  const supabase = getSupabaseClient();
  if (!supabase) {
    const idx = memoryStore.orders.findIndex((o) => o.id === cleanCode);
    if (idx === -1) return null;
    const current = memoryStore.orders[idx];
    if (current.status === 'Pronto') return current;
    const nextStatus: OrderStatus = current.status === 'Novo' ? 'Em preparo' : 'Pronto';
    const updated: Order = { ...current, status: nextStatus };
    memoryStore.orders[idx] = updated;
    return updated;
  }

  const { data: existing, error: fetchError } = await supabase
    .from('orders')
    .select('*')
    .eq('order_code', cleanCode)
    .maybeSingle();

  if (fetchError) {
    if (isMissingTableError(fetchError)) {
      supabaseTablesMissing = true;
      const idx = memoryStore.orders.findIndex((o) => o.id === cleanCode);
      if (idx === -1) return null;
      const current = memoryStore.orders[idx];
      if (current.status === 'Pronto') return current;
      const nextStatus: OrderStatus = current.status === 'Novo' ? 'Em preparo' : 'Pronto';
      const updated: Order = { ...current, status: nextStatus };
      memoryStore.orders[idx] = updated;
      return updated;
    }
    throw mapSupabaseError(fetchError, 'orders');
  }
  if (!existing) return null;

  const current = existing as OrderRow;
  if (current.status === 'Pronto') {
    return rowToOrder(current);
  }

  const nextStatus: OrderStatus = current.status === 'Novo' ? 'Em preparo' : 'Pronto';
  const { data: updated, error: updateError } = await supabase
    .from('orders')
    .update({
      status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', current.id)
    .select('*')
    .single();

  if (updateError) {
    throw mapSupabaseError(updateError, 'orders');
  }

  return rowToOrder(updated as OrderRow);
}

export async function getVendorStoredHash(): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return memoryStore.vendorPasswordHash || null;
  }

  const { data, error } = await supabase
    .from('vendor_access')
    .select('password_hash')
    .eq('id', 'vendor_panel')
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      return memoryStore.vendorPasswordHash || null;
    }
    throw mapSupabaseError(error, 'vendor_access');
  }

  return (data as { password_hash?: string } | null)?.password_hash || null;
}

export async function saveVendorPasswordHash(password: string): Promise<void> {
  const hash = hashPasswordScrypt(password);
  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryStore.vendorPasswordHash = hash;
    return;
  }

  const { error } = await supabase.from('vendor_access').upsert(
    {
      id: 'vendor_panel',
      password_hash: hash,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  );

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      memoryStore.vendorPasswordHash = hash;
      return;
    }
    throw mapSupabaseError(error, 'vendor_access');
  }
}

export async function clearVendorStoredHash(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryStore.vendorPasswordHash = '';
    return;
  }
  const { error } = await supabase.from('vendor_access').delete().eq('id', 'vendor_panel');
  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      memoryStore.vendorPasswordHash = '';
      return;
    }
    throw mapSupabaseError(error, 'vendor_access');
  }
}

export async function getAdminStoredHash(): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return memoryStore.adminPasswordHash || null;
  }

  const { data, error } = await supabase
    .from('vendor_access')
    .select('password_hash')
    .eq('id', 'admin_panel')
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      return memoryStore.adminPasswordHash || null;
    }
    throw mapSupabaseError(error, 'vendor_access');
  }

  return (data as { password_hash?: string } | null)?.password_hash || null;
}

export async function saveAdminPasswordHash(password: string): Promise<void> {
  const hash = hashPasswordScrypt(password);
  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryStore.adminPasswordHash = hash;
    return;
  }

  const { error } = await supabase.from('vendor_access').upsert(
    {
      id: 'admin_panel',
      password_hash: hash,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  );

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      memoryStore.adminPasswordHash = hash;
      return;
    }
    throw mapSupabaseError(error, 'vendor_access');
  }
}

export async function listStaffRoles(): Promise<StaffRoleEntry[]> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return [...memoryStore.staffRoles];
  }

  const { data, error } = await supabase
    .from('staff_roles')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      return [...memoryStore.staffRoles];
    }
    throw mapSupabaseError(error, 'staff_roles');
  }

  return ((data || []) as StaffRoleRow[]).map((r) => ({
    email: r.email,
    login: r.login,
    name: r.name,
    role: r.role,
  }));
}

export async function findStaffRoleByEmail(email: string): Promise<StaffRoleEntry | null> {
  const emailLower = email.trim().toLowerCase();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return memoryStore.staffRoles.find((r) => r.email === emailLower) || null;
  }

  const { data, error } = await supabase
    .from('staff_roles')
    .select('*')
    .eq('email', emailLower)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      return memoryStore.staffRoles.find((r) => r.email === emailLower) || null;
    }
    throw mapSupabaseError(error, 'staff_roles');
  }

  if (!data) return null;
  const r = data as StaffRoleRow;
  return {
    email: r.email,
    login: r.login,
    name: r.name,
    role: r.role,
  };
}

export async function upsertStaffRole(entry: StaffRoleEntry): Promise<void> {
  const emailLower = entry.email.trim().toLowerCase();
  const cleanName = entry.name.trim().slice(0, 80);
  const cleanLogin = (entry.login || emailLower).trim().slice(0, 160);
  const cleanRole: 'vendedor' | 'administrador' =
    entry.role === 'administrador' ? 'administrador' : 'vendedor';

  const supabase = getSupabaseClient();
  if (!supabase) {
    const idx = memoryStore.staffRoles.findIndex((r) => r.email === emailLower);
    const item: StaffRoleEntry = {
      email: emailLower,
      login: cleanLogin,
      name: cleanName,
      role: cleanRole,
    };
    if (idx === -1) {
      memoryStore.staffRoles.push(item);
    } else {
      memoryStore.staffRoles[idx] = item;
    }
    return;
  }

  const { error } = await supabase.from('staff_roles').upsert(
    {
      email: emailLower,
      login: cleanLogin,
      name: cleanName,
      role: cleanRole,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'email' },
  );

  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      const idx = memoryStore.staffRoles.findIndex((r) => r.email === emailLower);
      const item: StaffRoleEntry = {
        email: emailLower,
        login: cleanLogin,
        name: cleanName,
        role: cleanRole,
      };
      if (idx === -1) {
        memoryStore.staffRoles.push(item);
      } else {
        memoryStore.staffRoles[idx] = item;
      }
      return;
    }
    throw mapSupabaseError(error, 'staff_roles');
  }
}

export async function deleteStaffRole(email: string): Promise<void> {
  const emailLower = email.trim().toLowerCase();
  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryStore.staffRoles = memoryStore.staffRoles.filter((r) => r.email !== emailLower);
    return;
  }

  const { error } = await supabase.from('staff_roles').delete().eq('email', emailLower);
  if (error) {
    if (isMissingTableError(error)) {
      supabaseTablesMissing = true;
      memoryStore.staffRoles = memoryStore.staffRoles.filter((r) => r.email !== emailLower);
      return;
    }
    throw mapSupabaseError(error, 'staff_roles');
  }
}

export function getSupabasePublicConfig(): {
  supabaseUrl: string;
  supabasePublishableKey: string;
} {
  const supabaseUrl = resolveSupabaseUrl();
  const supabasePublishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!supabaseUrl.startsWith('https://') || !supabasePublishableKey) {
    return { supabaseUrl: '', supabasePublishableKey: '' };
  }
  return { supabaseUrl, supabasePublishableKey };
}

let cachedJwks: { keys: unknown[] } | null = null;
let cachedJwksUrl = '';
let cachedJwksFetchedAt = 0;

async function fetchConfiguredJwks(): Promise<{ keys: unknown[] } | undefined> {
  const jwksUrl = (process.env.SUPABASE_JWKS_URL || '').trim();
  if (!jwksUrl.startsWith('https://')) return undefined;
  const now = Date.now();
  if (cachedJwks && cachedJwksUrl === jwksUrl && now - cachedJwksFetchedAt < 10 * 60 * 1000) {
    return cachedJwks;
  }
  const response = await fetch(jwksUrl);
  if (!response.ok) return undefined;
  const json = (await response.json()) as { keys?: unknown[] };
  if (!json || !Array.isArray(json.keys)) return undefined;
  cachedJwks = { keys: json.keys };
  cachedJwksUrl = jwksUrl;
  cachedJwksFetchedAt = now;
  return cachedJwks;
}

export async function verifySupabaseAccessToken(accessToken: string): Promise<{
  email: string;
  emailVerified: boolean;
  name: string;
}> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase não configurado no servidor.');
  }

  const jwks = await fetchConfiguredJwks().catch(() => undefined);
  if (jwks) {
    const { error: claimsError } = await supabase.auth.getClaims(accessToken, {
      jwks: jwks as { keys: [] },
    });
    if (claimsError) {
      throw new Error('Token Supabase inválido ou expirado.');
    }
  }

  const { data, error } = await supabase.auth.getUser(accessToken);
  if (error || !data?.user) {
    throw new Error('Token Supabase inválido ou expirado.');
  }
  const user = data.user;
  const email = (user.email || '').trim().toLowerCase();
  const emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
  const metaName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : typeof user.user_metadata?.name === 'string'
        ? user.user_metadata.name
        : '';
  return {
    email,
    emailVerified,
    name: metaName.trim() || email,
  };
}

export function createSupabaseAuthClient(): SupabaseClient | null {
  const { supabaseUrl, supabasePublishableKey } = getSupabasePublicConfig();
  const key = supabasePublishableKey || resolveSupabaseSecretKey();
  if (!supabaseUrl || !key) {
    return null;
  }
  return createClient(supabaseUrl, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

