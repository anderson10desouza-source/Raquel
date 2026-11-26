export type MenuCategory = 'hamburgueres' | 'batatinhas' | 'bebidas' | 'sanduiches';

export interface MenuItem {
  id: string;
  category: MenuCategory;
  name: string;
  price: number;
  img: string;
  desc: string;
  featured?: boolean;
}

export type DeliveryMode = 'entrega' | 'retirada';
export type PaymentMethod = 'Pix' | 'Cartão' | 'Dinheiro';
export type OrderStatus = 'Novo' | 'Em preparo' | 'Pronto';

export interface Order {
  id: string;
  customerName: string;
  customerPhone: string;
  deliveryMode: DeliveryMode;
  deliveryAddress: string;
  deliveryNeighborhood: string;
  deliveryReference: string;
  paymentMethod: PaymentMethod;
  changeFor: string;
  orderNotes: string;
  status: OrderStatus;
  itemsSummary: string;
  addressOrNote: string;
  total: number;
  createdAt: string;
}

export interface LicenseState {
  isLocked: boolean;
  expiryDate: string;
  currentKey: string;
}

export interface StaffRoleEntry {
  email: string;
  login?: string;
  name: string;
  role: 'vendedor' | 'administrador';
}

export interface VendorLoginEntry {
  login: string;
  name: string;
  salt: string;
  passwordHash: string;
  active: boolean;
}

export const CATEGORY_META: {
  id: MenuCategory;
  label: string;
  icon: string;
}[] = [
  { id: 'hamburgueres', label: 'Hambúrgueres', icon: 'lunch_dining' },
  { id: 'batatinhas', label: 'Batatinhas', icon: 'tapas' },
  { id: 'bebidas', label: 'Bebidas', icon: 'local_drink' },
  { id: 'sanduiches', label: 'Sanduíches', icon: 'bakery_dining' },
];

export const IMG_BURGER_ESPECIAL = '/src/assets/images/burger_especial_1795699812169.jpg';
export const IMG_BURGER_CLASSIC = '/src/assets/images/burger_classic_1795699814205.jpg';
export const IMG_FRIES_CHEDDAR = '/src/assets/images/fries_cheddar_1795699812373.jpg';
export const IMG_DRINKS_COLD = '/src/assets/images/drinks_cold_1795699814464.jpg';

export const MENU_ITEMS: MenuItem[] = [
  // Hambúrgueres
  {
    id: 'x-calabresa-h',
    category: 'hamburgueres',
    name: '3 X - Calabresa',
    price: 20,
    img: IMG_BURGER_CLASSIC,
    desc: 'Pão Bola, Calabresa, queijo, presunto, alface, tomate e molho',
  },
  {
    id: 'x-hamburguer',
    category: 'hamburgueres',
    name: '3 X - Hambúrguer',
    price: 20,
    img: IMG_BURGER_CLASSIC,
    desc: 'Pão Bola, hambúrguer, queijo, presunto, alface, tomate e molho',
  },
  {
    id: 'minuano',
    category: 'hamburgueres',
    name: '3 Minuano',
    price: 25,
    img: IMG_BURGER_CLASSIC,
    desc: 'Pão Bola, hambúrguer, ovo, queijo, presunto, alface, tomate e molho',
  },
  {
    id: 'minuano-esp',
    category: 'hamburgueres',
    name: '3 Minuano Especial',
    price: 30,
    img: IMG_BURGER_ESPECIAL,
    desc: 'Pão Bola, Hambúrguer, ovo, salsicha, queijo, presunto, alface, tomate e molho',
  },
  {
    id: 'x-bacon',
    category: 'hamburgueres',
    name: '3 X - Bacon',
    price: 30,
    img: IMG_BURGER_CLASSIC,
    desc: 'Pão Bola, bacon, ovo, hambúrguer, queijo, presunto, alface, tomate e molho',
  },
  {
    id: 'especial-casa',
    category: 'hamburgueres',
    name: '2 Especial da Casa',
    price: 30,
    img: IMG_BURGER_ESPECIAL,
    desc: 'Pão Bola, Carne de Sol, ovo, bacon, calabresa, hambúrguer, queijo, presunto, alface e molho',
    featured: true,
  },
  {
    id: 'carne-sol',
    category: 'hamburgueres',
    name: '1 Carne de Sol',
    price: 20,
    img: IMG_BURGER_ESPECIAL,
    desc: 'Pão bola, carne de sol, bacon, ovo, cheddar, queijo, presunto, alface, tomate e molho',
  },
  {
    id: 'mistao',
    category: 'hamburgueres',
    name: '1 Mistão',
    price: 25,
    img: IMG_BURGER_ESPECIAL,
    desc: 'Pão Bola, hambúrguer, ovo, bacon, calabresa, carne de sol, salsicha, frango, queijo, presunto, alface, tomate e molho',
  },
  // Batatinhas
  {
    id: 'batata-simples',
    category: 'batatinhas',
    name: 'Batatinha Simples',
    price: 8,
    img: IMG_FRIES_CHEDDAR,
    desc: 'Porção individual crocante na hora com sal e orégano',
  },
  {
    id: 'batata-calabresa',
    category: 'batatinhas',
    name: 'Batatinha com Calabresa',
    price: 12,
    img: IMG_FRIES_CHEDDAR,
    desc: 'Batata frita crocante acompanhada de calabresa acebolada',
  },
  {
    id: 'batata-bacon-cheddar',
    category: 'batatinhas',
    name: 'Batatinha com Bacon e Cheddar',
    price: 15,
    img: IMG_FRIES_CHEDDAR,
    desc: 'Batata frita coberta com cheddar cremoso e cubos de bacon',
  },
  {
    id: 'batata-codorna',
    category: 'batatinhas',
    name: 'Batatinha com Ovo de Codorna, Bacon e Cheddar',
    price: 18,
    img: IMG_FRIES_CHEDDAR,
    desc: 'Porção completa com ovos de codorna, bacon crocante e cheddar',
  },
  // Bebidas
  {
    id: 'coca-1l',
    category: 'bebidas',
    name: 'Coca-Cola 1L',
    price: 12,
    img: IMG_DRINKS_COLD,
    desc: 'Garrafa 1 litro bem gelada para compartilhar',
  },
  {
    id: 'guarana-1l',
    category: 'bebidas',
    name: 'Guaraná 1L',
    price: 9,
    img: IMG_DRINKS_COLD,
    desc: 'Guaraná Antarctica 1 litro gelado',
  },
  {
    id: 'refri-lata',
    category: 'bebidas',
    name: 'Refrigerante Lata',
    price: 6,
    img: IMG_DRINKS_COLD,
    desc: 'Coca-Cola, Guaraná ou Fanta Laranja (350ml)',
  },
  {
    id: 'suco-polpa',
    category: 'bebidas',
    name: 'Suco da Polpa (300 ml)',
    price: 6,
    img: IMG_DRINKS_COLD,
    desc: 'Maracujá, acerola, goiaba ou cajá preparado na hora',
  },
  // Sanduíches
  {
    id: 'sand-calabresa',
    category: 'sanduiches',
    name: 'X-Calabresa',
    price: 18,
    img: IMG_BURGER_CLASSIC,
    desc: 'Pão bola, calabresa, bacon, queijo, presunto, hambúrguer e salada',
  },
  {
    id: 'sand-frango',
    category: 'sanduiches',
    name: 'X-Frango',
    price: 21,
    img: IMG_BURGER_CLASSIC,
    desc: 'Pão bola, frango, calabresa, cheddar e bacon, queijo, presunto e salada',
  },
  {
    id: 'sand-frango-esp',
    category: 'sanduiches',
    name: 'Frango Especial',
    price: 25,
    img: IMG_BURGER_ESPECIAL,
    desc: 'Pão bola, frango, ovo, bacon, hambúrguer, calabresa, salsicha, queijo, presunto e salada',
  },
  {
    id: 'sand-xtudo',
    category: 'sanduiches',
    name: 'X-Tudo',
    price: 26,
    img: IMG_BURGER_ESPECIAL,
    desc: 'Pão bola, alcatra, frango, hambúrguer, calabresa, bacon, salsicha, ovo, queijo, presunto, molho e salada',
  },
  {
    id: 'sand-especial',
    category: 'sanduiches',
    name: 'Especial',
    price: 20,
    img: IMG_BURGER_CLASSIC,
    desc: 'Pão bola, alcatra, bacon, ovo, queijo, presunto, salada e molho',
  },
];

export const INITIAL_CART: Record<string, number> = {};

export const INITIAL_PAUSED_IDS: string[] = ['coca-1l'];

export const INITIAL_ORDERS: Order[] = [
  {
    id: '#RQ-408',
    customerName: 'Maria Oliveira',
    customerPhone: '(82) 99912-4410',
    deliveryMode: 'entrega',
    deliveryAddress: 'Rua das Palmeiras, nº 145',
    deliveryNeighborhood: 'Centro',
    deliveryReference: 'Casa de portão branco ao lado da padaria',
    paymentMethod: 'Pix',
    changeFor: '',
    orderNotes: 'Sem cebola na calabresa',
    status: 'Novo',
    itemsSummary: '1x 2 Especial da Casa (R$ 30,00) • 1x 3 X - Calabresa (R$ 20,00)',
    addressOrNote: 'Rua das Palmeiras, nº 145 — Centro (Ref: Casa de portão branco ao lado da padaria)',
    total: 50,
    createdAt: '26/11/2026 05:55',
  },
  {
    id: '#RQ-407',
    customerName: 'Carlos Eduardo',
    customerPhone: '(82) 99841-7703',
    deliveryMode: 'retirada',
    deliveryAddress: 'Retirada no balcão',
    deliveryNeighborhood: '',
    deliveryReference: 'Cliente retira em 15 minutos',
    paymentMethod: 'Cartão',
    changeFor: '',
    orderNotes: 'Maionese temperada à parte',
    status: 'Em preparo',
    itemsSummary: '2x X-Tudo (R$ 52,00) • 1x Coca-Cola 1L (R$ 12,00)',
    addressOrNote: 'Retirada no balcão — Cliente retira em 15 minutos',
    total: 64,
    createdAt: '26/11/2026 05:43',
  },
];

export const INITIAL_LICENSE: LicenseState = {
  isLocked: false,
  expiryDate: '10/12/2026 23:59',
  currentKey: 'RAQUEL-3030',
};

export function formatBRL(val: number): string {
  return `R$ ${val.toFixed(2).replace('.', ',')}`;
}

export function formatDateTimeBR(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function isValidDateTimeBR(value: string): boolean {
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  const hh = Number(match[4]);
  const min = Number(match[5]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || hh > 23 || min > 59) return false;
  const dt = new Date(yyyy, mm - 1, dd, hh, min);
  return (
    dt.getFullYear() === yyyy &&
    dt.getMonth() === mm - 1 &&
    dt.getDate() === dd
  );
}

export function parseDateTimeBR(value: string): Date | null {
  const trimmed = value.trim();
  const withTime = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(trimmed);
  if (withTime) {
    return new Date(
      Number(withTime[3]),
      Number(withTime[2]) - 1,
      Number(withTime[1]),
      Number(withTime[4]),
      Number(withTime[5]),
    );
  }
  const dateOnly = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (dateOnly) {
    return new Date(
      Number(dateOnly[3]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[1]),
      23,
      59,
    );
  }
  return null;
}

export function isValidVendorLogin(value: string): boolean {
  const clean = value.trim().toLowerCase();
  return /^[a-z0-9_-]{3,60}$/.test(clean);
}

export const DEFAULT_VENDOR_CREDENTIALS = {
  name: 'Raquel',
  login: 'raquel',
  password: '123',
} as const;

export function generateRandomSaltHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashVendorPassword(salt: string, password: string): Promise<string> {
  const encoded = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
