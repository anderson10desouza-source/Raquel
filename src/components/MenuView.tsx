import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ADMIN_NAME,
  CATEGORY_META,
  MENU_ITEMS,
  formatBRL,
  isValidDateTimeBR,
  type DeliveryMode,
  type LicenseState,
  type MenuCategory,
  type MenuItem,
  type PaymentMethod,
  type UserRole,
} from '../data/menuData';
import { FoodImage } from './FoodImage';
import { PWAInstallButton } from './PWAInstallButton';

function getPhoneDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 11);
}

function formatPhoneBR(value: string): string {
  const digits = getPhoneDigits(value);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

interface MenuViewProps {
  cart: Record<string, number>;
  onUpdateQty: (id: string, delta: number) => void;
  pausedIds: string[];
  storeOpen: boolean;
  license: LicenseState;
  onSaveAdminLicense: (newKey: string, newExpiry: string) => Promise<void>;
  onUnlockWithKey: (enteredKey: string) => Promise<{ ok: boolean; error?: string }>;
  onPlaceOrder: (payload: {
    customerName: string;
    customerPhone: string;
    deliveryMode: DeliveryMode;
    deliveryAddress: string;
    deliveryNeighborhood: string;
    deliveryReference: string;
    paymentMethod: PaymentMethod;
    changeFor: string;
    orderNotes: string;
  }) => Promise<string>;
  userRole: UserRole;
  userEmail: string | null;
  authLoading: boolean;
  authError: string;
  adminNotice: string;
  passwordRecoveryMode: boolean;
  vendorPasswordConfigured: boolean;
  adminPasswordConfigured: boolean;
  supabaseConfigured: boolean;
  onSignInAdmin: (email: string, password: string) => Promise<boolean>;
  onSignInAdminPassword: (password: string) => Promise<boolean>;
  onBootstrapAdminPassword: (password: string) => Promise<boolean>;
  onSignUpAdmin: (email: string, password: string) => Promise<boolean>;
  onResetAdminPassword: (email: string) => Promise<void>;
  onCompletePasswordRecovery: (newPassword: string) => Promise<boolean>;
  onSignInVendor: (password: string) => Promise<boolean>;
  onSignOut: () => Promise<void>;
  onOpenVendorPanel: (tab?: 'orders' | 'team') => void;
  compactWidth?: boolean;
}

export function MenuView({
  cart,
  onUpdateQty,
  pausedIds,
  storeOpen,
  license,
  onSaveAdminLicense,
  onUnlockWithKey,
  onPlaceOrder,
  userRole,
  userEmail,
  authLoading,
  authError,
  adminNotice,
  passwordRecoveryMode,
  vendorPasswordConfigured,
  adminPasswordConfigured,
  supabaseConfigured,
  onSignInAdmin,
  onSignInAdminPassword,
  onBootstrapAdminPassword,
  onSignUpAdmin,
  onResetAdminPassword,
  onCompletePasswordRecovery,
  onSignInVendor,
  onSignOut,
  onOpenVendorPanel,
  compactWidth = false,
}: MenuViewProps) {
  const [activeTab, setActiveTab] = useState<MenuCategory>('hamburgueres');
  const [searchQuery, setSearchQuery] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderSentState, setOrderSentState] = useState<'idle' | 'submitting' | 'sent'>('idle');
  const [orderError, setOrderError] = useState('');
  const [orderPlacedInfo, setOrderPlacedInfo] = useState<{
    id: string;
    customerName: string;
    customerPhone: string;
    deliverySummary: string;
  } | null>(null);
  const [lastSentOrder, setLastSentOrder] = useState<{
    id: string;
    customerName: string;
    customerPhone: string;
    deliverySummary: string;
  } | null>(null);
  const checkoutModalRef = useRef<HTMLDivElement | null>(null);
  const sentTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (sentTimerRef.current !== null) {
        window.clearTimeout(sentTimerRef.current);
      }
    };
  }, []);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('entrega');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryNeighborhood, setDeliveryNeighborhood] = useState('');
  const [deliveryReference, setDeliveryReference] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Pix');
  const [changeFor, setChangeFor] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [formValidationError, setFormValidationError] = useState('');

  const [licenseOpen, setLicenseOpen] = useState(false);
  const [accessMode, setAccessMode] = useState<'vendedor' | 'admin'>('vendedor');
  const [vendorPassInput, setVendorPassInput] = useState('');
  const [showVendorPass, setShowVendorPass] = useState(false);
  const [adminAuthAction, setAdminAuthAction] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [adminLoginMethod, setAdminLoginMethod] = useState<'password' | 'supabase'>(
    adminPasswordConfigured ? 'password' : 'supabase',
  );
  const [adminOnlyPassInput, setAdminOnlyPassInput] = useState('');
  const [showAdminOnlyPass, setShowAdminOnlyPass] = useState(false);
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminPassInput, setAdminPassInput] = useState('');
  const [newRecoveryPassInput, setNewRecoveryPassInput] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);

  useEffect(() => {
    if (adminPasswordConfigured) {
      setAdminLoginMethod('password');
    }
  }, [adminPasswordConfigured]);
  const [localLoginError, setLocalLoginError] = useState('');
  const [licenseInput, setLicenseInput] = useState('');
  const [adminDateInput, setAdminDateInput] = useState(
    license.expiryDate.split(' ')[0] || '10/12/2026',
  );
  const [adminTimeInput, setAdminTimeInput] = useState(
    license.expiryDate.split(' ')[1] || '23:59',
  );
  const [licenseFeedback, setLicenseFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (passwordRecoveryMode) {
      setLicenseOpen(true);
      setAccessMode('admin');
    }
  }, [passwordRecoveryMode]);

  const isStaff = userRole === 'vendedor' || userRole === 'administrador';
  const isAdmin = userRole === 'administrador';

  const featuredItem = useMemo(
    () => MENU_ITEMS.find((item) => item.id === 'especial-casa') ?? MENU_ITEMS[0],
    [],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const itemsByCategory = useMemo(() => {
    const grouped: Record<MenuCategory, MenuItem[]> = {
      hamburgueres: [],
      batatinhas: [],
      bebidas: [],
      sanduiches: [],
    };
    for (const item of MENU_ITEMS) {
      const matchesSearch =
        !normalizedQuery ||
        item.name.toLowerCase().includes(normalizedQuery) ||
        item.desc.toLowerCase().includes(normalizedQuery);
      if (matchesSearch) {
        grouped[item.category].push(item);
      }
    }
    return grouped;
  }, [normalizedQuery]);

  const totalMatches = useMemo(
    () =>
      CATEGORY_META.reduce(
        (acc, cat) => acc + itemsByCategory[cat.id].length,
        0,
      ),
    [itemsByCategory],
  );

  const { cartCount, cartTotal, cartEntries } = useMemo(() => {
    let count = 0;
    let total = 0;
    const entries: { item: MenuItem; qty: number }[] = [];
    for (const [id, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const item = MENU_ITEMS.find((m) => m.id === id);
      if (item) {
        count += qty;
        total += item.price * qty;
        entries.push({ item, qty });
      }
    }
    return { cartCount: count, cartTotal: total, cartEntries: entries };
  }, [cart]);

  const canOrder = storeOpen && !license.isLocked;
  const featuredPaused = pausedIds.includes(featuredItem.id);
  const featuredQty = cart[featuredItem.id] || 0;

  const handleConfirmOrder = async () => {
    if (!canOrder || cartEntries.length === 0 || submittingOrder) return;
    if (customerName.trim().length < 2) {
      setFormValidationError('Informe seu nome completo para sabermos quem fez o pedido.');
      return;
    }
    const phoneDigits = getPhoneDigits(customerPhone);
    if (phoneDigits.length < 10) {
      setFormValidationError('Informe o número do celular com DDD (ex: (82) 99999-9999) para contato.');
      return;
    }
    if (deliveryMode === 'entrega') {
      if (deliveryAddress.trim().length < 3) {
        setFormValidationError('Informe a rua/avenida e o número da entrega.');
        return;
      }
      if (deliveryNeighborhood.trim().length < 2) {
        setFormValidationError('Informe o bairro da entrega.');
        return;
      }
    }
    setFormValidationError('');
    setOrderError('');
    setSubmittingOrder(true);
    setOrderSentState('submitting');
    try {
      const cleanName = customerName.trim();
      const cleanPhone = formatPhoneBR(phoneDigits);
      const cleanAddr = deliveryAddress.trim();
      const cleanNeigh = deliveryNeighborhood.trim();
      const cleanRef = deliveryReference.trim();
      const newId = await onPlaceOrder({
        customerName: cleanName,
        customerPhone: cleanPhone,
        deliveryMode,
        deliveryAddress: cleanAddr,
        deliveryNeighborhood: cleanNeigh,
        deliveryReference: cleanRef,
        paymentMethod,
        changeFor: changeFor.trim(),
        orderNotes: orderNotes.trim(),
      });
      const placed = {
        id: newId,
        customerName: cleanName,
        customerPhone: cleanPhone,
        deliverySummary:
          deliveryMode === 'entrega'
            ? `${cleanAddr} — ${cleanNeigh}${cleanRef ? ` (${cleanRef})` : ''}`
            : `Retirada no balcão${cleanRef ? ` (${cleanRef})` : ''}`,
      };
      setOrderSentState('sent');
      setLastSentOrder(placed);
      setOrderNotes('');
      setChangeFor('');
      if (sentTimerRef.current !== null) {
        window.clearTimeout(sentTimerRef.current);
      }
      sentTimerRef.current = window.setTimeout(() => {
        setCheckoutOpen(false);
        setOrderPlacedInfo(null);
        setOrderSentState('idle');
      }, 1100);
    } catch {
      setOrderSentState('idle');
      setOrderError('Não foi possível enviar o pedido agora. Tente novamente.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleRenewSubmit = async () => {
    if (!isStaff) return;
    if (isAdmin) {
      const cleanKey = licenseInput.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      const combinedExpiry = `${adminDateInput.trim()} ${adminTimeInput.trim()}`;
      if (cleanKey.length < 4) {
        setLicenseFeedback({
          type: 'error',
          text: 'Informe uma senha com pelo menos 4 caracteres.',
        });
        return;
      }
      if (!isValidDateTimeBR(combinedExpiry)) {
        setLicenseFeedback({
          type: 'error',
          text: 'Informe data (DD/MM/AAAA) e hora (HH:mm) válidas.',
        });
        return;
      }
      try {
        await onSaveAdminLicense(cleanKey, combinedExpiry);
        setLicenseFeedback({
          type: 'success',
          text: `Senha ${cleanKey} e vencimento ${combinedExpiry} salvos.`,
        });
      } catch (error) {
        setLicenseFeedback({
          type: 'error',
          text: error instanceof Error ? error.message : 'Não foi possível salvar a licença.',
        });
      }
      return;
    }

    const result = await onUnlockWithKey(licenseInput);
    if (result.ok) {
      setLicenseFeedback({
        type: 'success',
        text: `Licença liberada e ativa até ${license.expiryDate}.`,
      });
      setLicenseInput('');
    } else {
      setLicenseFeedback({
        type: 'error',
        text:
          result.error || 'Senha incorreta. Solicite a senha de liberação ao administrador.',
      });
    }
  };

  const containerMaxWidth = compactWidth ? 'max-w-[460px]' : 'max-w-[430px] lg:max-w-5xl';

  return (
    <div
      className={`min-h-[calc(100vh-49px)] w-full ${containerMaxWidth} mx-auto bg-light-surface dark:bg-dark-surface flex flex-col relative transition-colors`}
    >
      {/* Top Brand Header */}
      <header className="sticky top-0 z-30 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-md border-b border-light-outline-variant dark:border-dark-outline-variant px-page-margin py-gutter-md flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-md min-w-0">
          <div className="w-10 h-10 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              lunch_dining
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-gutter-sm">
              <h1 className="font-display text-headline-lg-mobile text-light-on-surface dark:text-dark-on-surface tracking-tight uppercase leading-none">
                RAQUEL
              </h1>
              <span
                role="status"
                aria-label={canOrder ? 'Loja aberta' : 'Loja indisponível'}
                className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                  canOrder
                    ? 'bg-success'
                    : 'bg-light-primary-container dark:bg-dark-primary-container'
                }`}
              />
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums truncate">
              {license.isLocked
                ? 'Sistema em manutenção • (82) 99614-0221'
                : storeOpen
                  ? 'Aberto agora • (82) 99614-0221'
                  : 'Fechado no momento • (82) 99614-0221'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-gutter-xs shrink-0">
          <PWAInstallButton compact />

          {/* Subtle License / Restricted Staff Access Button */}
          <button
            type="button"
            onClick={() => {
              setLicenseFeedback(null);
              setLocalLoginError('');
              setVendorPassInput('');
              setAccessMode('vendedor');
              setLicenseInput('');
              const [d, t] = license.expiryDate.split(' ');
              setAdminDateInput(d || '10/12/2026');
              setAdminTimeInput(t || '23:59');
              setLicenseOpen(true);
            }}
            aria-label="Status do sistema e acesso restrito"
            className="inline-flex items-center gap-gutter-xs rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-gutter-xs min-h-[36px] text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high shrink-0 cursor-pointer"
          >
            <span
              className={`material-symbols-outlined text-[16px] ${
                license.isLocked ? 'text-light-error dark:text-dark-error' : 'text-success'
              }`}
              aria-hidden="true"
            >
              {license.isLocked ? 'lock' : 'verified_user'}
            </span>
            <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
              {license.isLocked ? 'Bloqueada' : 'Ativo'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col gap-gutter-xl px-page-margin pt-gutter-lg pb-8">
        {!canOrder && (
          <div
            role="alert"
            className="rounded-md bg-light-error-container dark:bg-dark-error-container border border-light-error dark:border-dark-error px-gutter-lg py-gutter-md flex items-center gap-gutter-sm text-light-on-error-container dark:text-dark-on-error-container"
          >
            <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">
              {license.isLocked ? 'lock' : 'schedule'}
            </span>
            <p className="font-body text-body-sm">
              {license.isLocked
                ? `Pedidos temporariamente suspensos: licença mensal expirada. Solicite a liberação ao Administrador ${ADMIN_NAME}.`
                : 'A hamburgueria está fechada no momento. Você pode explorar o cardápio e montar sua sacola.'}
            </p>
          </div>
        )}

        {lastSentOrder && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-success px-gutter-lg py-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm"
          >
            <div className="flex items-start gap-gutter-sm min-w-0">
              <span className="material-symbols-outlined text-[22px] text-success shrink-0 mt-0.5" aria-hidden="true">
                task_alt
              </span>
              <div className="min-w-0">
                <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                  Pedido {lastSentOrder.id} enviado!
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  Já recebemos seu pedido e enviamos para a cozinha.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={() => {
                  setOrderPlacedInfo(lastSentOrder);
                  setOrderSentState('sent');
                  setCheckoutOpen(true);
                }}
                className="rounded-full bg-success text-on-success px-3.5 py-1.5 font-label text-label-sm cursor-pointer hover:opacity-90 transition-opacity"
              >
                Ver resumo
              </button>
              <button
                type="button"
                onClick={() => setLastSentOrder(null)}
                aria-label="Fechar aviso de pedido enviado"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Search Input */}
        <div className="relative">
          <span
            className="material-symbols-outlined text-[20px] text-light-outline dark:text-dark-outline absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          >
            search
          </span>
          <input
            id="menu-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar lanche, batatinha ou bebida..."
            aria-label="Buscar no cardápio"
            className="w-full rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant pl-10 pr-10 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-light-outline dark:text-dark-outline hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                close
              </span>
            </button>
          )}
        </div>

        {/* Featured Hero Card */}
        {!normalizedQuery && (
          <section aria-label="Destaque da casa">
            <article className="rounded-lg bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
              <div
                className={`relative ${
                  compactWidth ? 'h-44' : 'h-44 lg:h-64'
                } w-full bg-light-surface-container dark:bg-dark-surface-container`}
              >
                <FoodImage
                  src={featuredItem.img}
                  alt="2 Especial da Casa com carne de sol, bacon, ovo e calabresa"
                  category="hamburgueres"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-dark-surface via-dark-surface/40 to-transparent" />
                <div className="absolute top-3 left-3">
                  <span className="inline-flex items-center gap-gutter-xs rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-md py-gutter-xs">
                    <span
                      className="material-symbols-outlined text-[14px]"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                      aria-hidden="true"
                    >
                      local_fire_department
                    </span>
                    <span className="font-label text-label-sm uppercase">Mais pedido</span>
                  </span>
                </div>
                <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-gutter-sm">
                  <div>
                    <h2 className="font-headline text-headline-lg-mobile text-dark-on-background leading-tight">
                      {featuredItem.name}
                    </h2>
                    <p className="font-body text-body-sm text-dark-on-surface-variant">
                      Carne de sol, bacon, ovo, calabresa e hambúrguer
                    </p>
                  </div>
                  <span className="font-headline text-headline-md text-accent tabular-nums shrink-0">
                    R$ {featuredItem.price}
                  </span>
                </div>
              </div>
              <div className="p-gutter-md flex items-center justify-between gap-gutter-md">
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  {featuredItem.desc}.
                </p>
                {featuredPaused ? (
                  <span className="shrink-0 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant px-gutter-md py-gutter-xs font-label text-label-sm">
                    Pausado
                  </span>
                ) : featuredQty === 0 ? (
                  <button
                    type="button"
                    onClick={() => onUpdateQty(featuredItem.id, 1)}
                    className="shrink-0 inline-flex items-center justify-center gap-gutter-xs rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-gutter-sm font-label transition-transform duration-150 hover:opacity-90 active:scale-95 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      add
                    </span>
                    <span className="text-label-lg">Adicionar</span>
                  </button>
                ) : (
                  <div className="shrink-0 inline-flex items-center gap-gutter-sm rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest border border-light-outline-variant dark:border-dark-outline-variant px-gutter-sm py-1">
                    <button
                      type="button"
                      onClick={() => onUpdateQty(featuredItem.id, -1)}
                      aria-label={`Remover um ${featuredItem.name}`}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-light-on-surface dark:text-dark-on-surface cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        remove
                      </span>
                    </button>
                    <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums min-w-[16px] text-center">
                      {featuredQty}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(featuredItem.id, 1)}
                      aria-label={`Adicionar mais um ${featuredItem.name}`}
                      className="w-7 h-7 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        add
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </article>
          </section>
        )}

        {/* Category Tabs & Menu Items */}
        <section aria-label="Categorias do cardápio" className="flex flex-col gap-gutter-lg">
          <div className="w-full">
            <div
              role="tablist"
              aria-label="Categorias"
              className="flex items-center gap-gutter-sm overflow-x-auto no-scrollbar pb-gutter-xs"
            >
              {CATEGORY_META.map((cat) => {
                const isSelected = activeTab === cat.id;
                return (
                  <button
                    key={cat.id}
                    role="tab"
                    id={`tab-${cat.id}`}
                    aria-selected={isSelected}
                    aria-controls={`panel-${cat.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => setActiveTab(cat.id)}
                    className={`shrink-0 inline-flex items-center gap-gutter-xs rounded-full px-gutter-lg py-gutter-sm font-label transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {cat.icon}
                    </span>
                    <span className="text-label-lg">{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category Panels */}
          {CATEGORY_META.map((cat) => {
            const items = itemsByCategory[cat.id];
            const isVisible = normalizedQuery ? items.length > 0 : activeTab === cat.id;
            if (!isVisible) return null;

            return (
              <div
                key={cat.id}
                role="tabpanel"
                id={`panel-${cat.id}`}
                aria-labelledby={`tab-${cat.id}`}
                className="flex flex-col gap-gutter-md"
              >
                <div className="flex items-baseline justify-between">
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface uppercase">
                    {cat.label}
                  </h2>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                    {items.length} {items.length === 1 ? 'opção' : 'opções'}
                  </span>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    compactWidth ? '' : 'lg:grid-cols-2'
                  } gap-gutter-md`}
                >
                  {items.map((item) => {
                    const qty = cart[item.id] || 0;
                    const isPaused = pausedIds.includes(item.id);
                    return (
                      <article
                        key={item.id}
                        className={`rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex items-center gap-gutter-md transition-opacity ${
                          isPaused ? 'opacity-65' : ''
                        }`}
                      >
                        <FoodImage
                          src={item.img}
                          alt={item.name}
                          category={item.category}
                          className="w-20 h-20 rounded-sm object-cover shrink-0 bg-light-surface-container-high dark:bg-dark-surface-container-high"
                        />
                        <div className="flex-1 min-w-0 flex flex-col gap-gutter-xs">
                          <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface leading-snug">
                            {item.name}
                          </h3>
                          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                            {item.desc}
                          </p>
                          <div className="flex items-center justify-between pt-gutter-xs">
                            <span className="font-headline text-title-lg text-accent tabular-nums">
                              {formatBRL(item.price)}
                            </span>

                            {isPaused ? (
                              <span className="rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant px-gutter-md py-1 font-label text-label-sm">
                                Pausado
                              </span>
                            ) : qty === 0 ? (
                              <button
                                type="button"
                                onClick={() => onUpdateQty(item.id, 1)}
                                aria-label={`Adicionar ${item.name}`}
                                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container transition-transform duration-150 active:scale-95 hover:opacity-90 cursor-pointer"
                              >
                                <span
                                  className="material-symbols-outlined text-[18px]"
                                  aria-hidden="true"
                                >
                                  add
                                </span>
                              </button>
                            ) : (
                              <div className="inline-flex items-center gap-gutter-sm rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest border border-light-outline-variant dark:border-dark-outline-variant px-gutter-xs py-0.5">
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(item.id, -1)}
                                  aria-label={`Remover um ${item.name}`}
                                  className="w-7 h-7 rounded-full flex items-center justify-center text-light-on-surface dark:text-dark-on-surface cursor-pointer"
                                >
                                  <span
                                    className="material-symbols-outlined text-[16px]"
                                    aria-hidden="true"
                                  >
                                    remove
                                  </span>
                                </button>
                                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums min-w-[14px] text-center">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(item.id, 1)}
                                  aria-label={`Adicionar mais um ${item.name}`}
                                  className="w-7 h-7 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center cursor-pointer"
                                >
                                  <span
                                    className="material-symbols-outlined text-[16px]"
                                    aria-hidden="true"
                                  >
                                    add
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Search Empty State */}
          {totalMatches === 0 && (
            <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-[32px] text-light-outline dark:text-dark-outline"
                aria-hidden="true"
              >
                search_off
              </span>
              <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                Nenhum item encontrado
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Tente buscar outro nome ou ingrediente.
              </p>
            </div>
          )}
        </section>

        {/* Quiet Footer with Restricted Staff Login Trigger */}
        <footer className="pt-4 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-between gap-4 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span>Raquel Hamburgueria</span>
          <button
            type="button"
            onClick={() => {
              setLicenseFeedback(null);
              setLocalLoginError('');
              setVendorPassInput('');
              setAccessMode('vendedor');
              setLicenseInput('');
              const [d, t] = license.expiryDate.split(' ');
              setAdminDateInput(d || '10/12/2026');
              setAdminTimeInput(t || '23:59');
              setLicenseOpen(true);
            }}
            className="inline-flex items-center gap-1 hover:text-light-on-surface dark:hover:text-dark-on-surface underline underline-offset-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              lock
            </span>
            <span>
              {isStaff
                ? isAdmin
                  ? 'Acessar Painel Admin'
                  : 'Acessar Pedidos'
                : 'Área da Vendedora / Admin'}
            </span>
          </button>
        </footer>
      </main>

      {/* Sticky Bottom Cart Bar */}
      {cartCount > 0 && (
        <div className="sticky bottom-0 z-30 w-full px-page-margin pb-gutter-lg pt-gutter-sm bg-gradient-to-t from-light-surface via-light-surface to-transparent dark:from-dark-surface dark:via-dark-surface dark:to-transparent">
          <button
            type="button"
            onClick={() => {
              if (sentTimerRef.current !== null) {
                window.clearTimeout(sentTimerRef.current);
              }
              setOrderPlacedInfo(null);
              setOrderSentState('idle');
              setFormValidationError('');
              setOrderError('');
              setCheckoutOpen(true);
            }}
            className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-3.5 flex items-center justify-between gap-gutter-md shadow-lg transition-transform duration-150 active:scale-[0.99] hover:opacity-95 cursor-pointer"
          >
            <div className="flex items-center gap-gutter-sm">
              <span className="inline-flex items-center justify-center min-w-[24px] h-[24px] px-gutter-xs rounded-full bg-accent text-dark-on-secondary font-label tabular-nums">
                <span className="text-label-sm">{cartCount}</span>
              </span>
              <span className="font-label text-label-lg">Ver sacola</span>
            </div>
            <span className="font-headline text-title-md tabular-nums">
              {formatBRL(cartTotal)}
            </span>
          </button>
        </div>
      )}

      {/* In-App Checkout Modal */}
      {checkoutOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Seu Pedido"
          className="fixed inset-0 z-50 bg-light-surface-container-lowest/80 dark:bg-dark-surface-container-lowest/80 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            ref={checkoutModalRef}
            className="w-full max-w-[430px] rounded-t-xl sm:rounded-xl bg-light-surface-container-high dark:bg-dark-surface-container-high border-t sm:border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-lg max-h-[88vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface uppercase">
                Seu Pedido
              </h2>
              <button
                type="button"
                onClick={() => {
                  if (sentTimerRef.current !== null) {
                    window.clearTimeout(sentTimerRef.current);
                  }
                  setOrderPlacedInfo(null);
                  setOrderSentState('idle');
                  setCheckoutOpen(false);
                }}
                aria-label="Fechar sacola"
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {orderPlacedInfo ? (
              <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-success p-gutter-lg text-center flex flex-col items-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-[36px] text-success"
                  aria-hidden="true"
                >
                  task_alt
                </span>
                <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  Pedido enviado para a cozinha!
                </h3>
                <p className="font-mono text-mono-md text-accent tabular-nums">
                  Pedido {orderPlacedInfo.id}
                </p>
                <div className="w-full rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high p-gutter-md text-left flex flex-col gap-1">
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                    <strong>Cliente:</strong> {orderPlacedInfo.customerName}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    <strong>Celular:</strong> {orderPlacedInfo.customerPhone}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <strong>Entrega/Local:</strong> {orderPlacedInfo.deliverySummary}
                  </p>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Previsão de preparo: 25 a 35 minutos.
                </p>
                <div className="w-full rounded-full bg-success text-on-success py-3 font-label text-label-lg flex items-center justify-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    task_alt
                  </span>
                  <span>Pedido enviado</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOrderPlacedInfo(null);
                    setOrderSentState('idle');
                    setCheckoutOpen(false);
                  }}
                  className="mt-gutter-xs rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest px-gutter-lg py-gutter-sm font-label text-label-lg text-light-on-surface dark:text-dark-on-surface cursor-pointer"
                >
                  Voltar ao cardápio
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-gutter-sm">
                  {cartEntries.length === 0 && orderSentState !== 'sent' ? (
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Sua sacola está vazia.
                    </p>
                  ) : cartEntries.length === 0 && orderSentState === 'sent' ? (
                    <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-success p-gutter-md flex items-center gap-gutter-sm text-light-on-surface dark:text-dark-on-surface">
                      <span className="material-symbols-outlined text-[20px] text-success shrink-0" aria-hidden="true">
                        task_alt
                      </span>
                      <span className="font-body text-body-sm">
                        Pedido enviado! Gerando comprovante...
                      </span>
                    </div>
                  ) : (
                    cartEntries.map(({ item, qty }) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-gutter-sm rounded-md bg-light-surface-container dark:bg-dark-surface-container p-gutter-md"
                      >
                        <div className="min-w-0">
                          <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                            {qty}x {item.name}
                          </p>
                          <p className="font-body text-body-sm text-accent tabular-nums">
                            {formatBRL(item.price * qty)}
                          </p>
                        </div>
                        <div className="inline-flex items-center gap-gutter-xs shrink-0">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.id, -1)}
                            aria-label={`Remover um ${item.name}`}
                            className="w-8 h-8 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high flex items-center justify-center text-light-on-surface dark:text-dark-on-surface cursor-pointer"
                          >
                            <span
                              className="material-symbols-outlined text-[16px]"
                              aria-hidden="true"
                            >
                              remove
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.id, 1)}
                            aria-label={`Adicionar mais um ${item.name}`}
                            className="w-8 h-8 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center cursor-pointer"
                          >
                            <span
                              className="material-symbols-outlined text-[16px]"
                              aria-hidden="true"
                            >
                              add
                            </span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex flex-col gap-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant pt-gutter-md">
                  {/* Customer Identity */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="customer-name"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Seu nome completo *
                      </label>
                      <input
                        id="customer-name"
                        type="text"
                        maxLength={80}
                        value={customerName}
                        onChange={(e) => {
                          setCustomerName(e.target.value);
                          if (formValidationError) setFormValidationError('');
                        }}
                        placeholder="Ex: Maria Silva"
                        className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="customer-phone"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Número do celular (WhatsApp) *
                      </label>
                      <input
                        id="customer-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        maxLength={16}
                        value={customerPhone}
                        onChange={(e) => {
                          setCustomerPhone(formatPhoneBR(e.target.value));
                          if (formValidationError) setFormValidationError('');
                        }}
                        placeholder="(82) 99999-9999"
                        className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                      />
                      <span className="font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Para a Raquel entrar em contato se precisar.
                      </span>
                    </div>
                  </div>

                  {/* Delivery Mode Toggle */}
                  <div className="grid grid-cols-2 gap-gutter-sm">
                    <button
                      type="button"
                      onClick={() => {
                        setDeliveryMode('entrega');
                        if (formValidationError) setFormValidationError('');
                      }}
                      className={`rounded-md px-gutter-md py-gutter-sm font-label text-label-lg flex items-center justify-center gap-gutter-xs cursor-pointer transition-colors ${
                        deliveryMode === 'entrega'
                          ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                          : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        delivery_dining
                      </span>
                      <span>Entrega</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeliveryMode('retirada');
                        if (formValidationError) setFormValidationError('');
                      }}
                      className={`rounded-md px-gutter-md py-gutter-sm font-label text-label-lg flex items-center justify-center gap-gutter-xs cursor-pointer transition-colors ${
                        deliveryMode === 'retirada'
                          ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                          : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        storefront
                      </span>
                      <span>Retirada</span>
                    </button>
                  </div>

                  {deliveryMode === 'entrega' ? (
                    <div className="flex flex-col gap-gutter-sm">
                      <div className="flex flex-col gap-gutter-xs">
                        <label
                          htmlFor="customer-address"
                          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Rua / Avenida e Número *
                        </label>
                        <input
                          id="customer-address"
                          type="text"
                          maxLength={200}
                          value={deliveryAddress}
                          onChange={(e) => {
                            setDeliveryAddress(e.target.value);
                            if (formValidationError) setFormValidationError('');
                          }}
                          placeholder="Ex: Rua das Palmeiras, nº 145"
                          className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor="customer-neighborhood"
                            className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          >
                            Bairro *
                          </label>
                          <input
                            id="customer-neighborhood"
                            type="text"
                            maxLength={100}
                            value={deliveryNeighborhood}
                            onChange={(e) => {
                              setDeliveryNeighborhood(e.target.value);
                              if (formValidationError) setFormValidationError('');
                            }}
                            placeholder="Ex: Centro"
                            className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                          />
                        </div>
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor="customer-reference"
                            className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          >
                            Ponto de referência / Compl.
                          </label>
                          <input
                            id="customer-reference"
                            type="text"
                            maxLength={180}
                            value={deliveryReference}
                            onChange={(e) => setDeliveryReference(e.target.value)}
                            placeholder="Ex: Portão branco, apto 2"
                            className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-gutter-sm">
                      <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2.5 flex items-center gap-gutter-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        <span className="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                          storefront
                        </span>
                        <span className="font-body text-body-sm">
                          Retirada no balcão da hamburgueria em aproximadamente 15–20 min.
                        </span>
                      </div>
                      <div className="flex flex-col gap-gutter-xs">
                        <label
                          htmlFor="pickup-reference"
                          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Quem retira / Horário (opcional)
                        </label>
                        <input
                          id="pickup-reference"
                          type="text"
                          maxLength={180}
                          value={deliveryReference}
                          onChange={(e) => setDeliveryReference(e.target.value)}
                          placeholder="Ex: Retiro em 20 minutos"
                          className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {/* Payment Method */}
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Forma de pagamento
                    </span>
                    <div className="grid grid-cols-3 gap-gutter-sm">
                      {(['Pix', 'Cartão', 'Dinheiro'] as PaymentMethod[]).map((method) => {
                        const active = paymentMethod === method;
                        return (
                          <button
                            key={method}
                            type="button"
                            onClick={() => setPaymentMethod(method)}
                            className={`rounded-md py-gutter-sm font-label text-label-sm cursor-pointer transition-colors ${
                              active
                                ? 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest border border-accent text-light-on-surface dark:text-dark-on-surface'
                                : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                            }`}
                          >
                            {method}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {paymentMethod === 'Dinheiro' && (
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="order-change-for"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Troco para quanto? (opcional)
                      </label>
                      <input
                        id="order-change-for"
                        type="text"
                        maxLength={40}
                        value={changeFor}
                        onChange={(e) => setChangeFor(e.target.value)}
                        placeholder="Ex: R$ 100,00 (ou sem troco)"
                        className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Preparation Notes */}
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="order-notes"
                      className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Observações do pedido (opcional)
                    </label>
                    <input
                      id="order-notes"
                      type="text"
                      maxLength={250}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Ex: Sem cebola, maionese à parte..."
                      className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-gutter-xs">
                    <span className="font-title text-title-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Total do pedido
                    </span>
                    <span className="font-headline text-headline-md text-accent tabular-nums">
                      {formatBRL(cartTotal)}
                    </span>
                  </div>

                  {!canOrder && (
                    <p className="font-body text-body-sm text-light-error dark:text-dark-error text-center">
                      {license.isLocked
                        ? 'Sistema bloqueado pelo vendedor. Não é possível enviar pedidos agora.'
                        : 'A loja está fechada no momento. Aguarde a reabertura para confirmar.'}
                    </p>
                  )}

                  {(formValidationError || orderError) && (
                    <p className="font-body text-body-sm text-light-error dark:text-dark-error text-center">
                      {formValidationError || orderError}
                    </p>
                  )}

                  {(submittingOrder || orderSentState === 'sent') && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`rounded-md px-3 py-2.5 flex items-center justify-center gap-2 font-body text-body-sm border ${
                        orderSentState === 'sent'
                          ? 'bg-light-surface-container dark:bg-dark-surface-container border-success text-success'
                          : 'bg-light-surface-container dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-[18px] shrink-0 ${
                          submittingOrder && orderSentState !== 'sent' ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {orderSentState === 'sent' ? 'task_alt' : 'progress_activity'}
                      </span>
                      <span>
                        {orderSentState === 'sent'
                          ? 'Pedido enviado! Voltando ao cardápio...'
                          : 'Enviando seu pedido para a cozinha...'}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      orderSentState === 'sent' ||
                      !canOrder ||
                      (cartEntries.length === 0 && orderSentState === 'idle') ||
                      submittingOrder
                    }
                    onClick={() => void handleConfirmOrder()}
                    className={`w-full rounded-full py-3.5 font-label text-label-lg flex items-center justify-center gap-gutter-sm transition-colors ${
                      orderSentState === 'sent'
                        ? 'bg-success text-on-success cursor-default'
                        : submittingOrder
                          ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container cursor-wait opacity-90'
                          : 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-opacity'
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-[20px] ${
                        submittingOrder && orderSentState !== 'sent' ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    >
                      {orderSentState === 'sent'
                        ? 'task_alt'
                        : submittingOrder
                          ? 'progress_activity'
                          : 'check_circle'}
                    </span>
                    <span>
                      {orderSentState === 'sent'
                        ? 'Pedido enviado!'
                        : submittingOrder
                          ? 'Enviando pedido...'
                          : 'Confirmar pedido'}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Restricted Staff Access & License Modal */}
      {licenseOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Acesso do Vendedor e Administrador"
          className="fixed inset-0 z-50 bg-light-surface-container-lowest/80 dark:bg-dark-surface-container-lowest/80 backdrop-blur-xs flex items-center justify-center p-page-margin"
        >
          <div className="w-full max-w-[380px] rounded-lg bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md shadow-2xl">
            <div className="flex items-start justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[24px] text-accent" aria-hidden="true">
                  vpn_key
                </span>
                <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  {isStaff ? 'Licença do Sistema' : 'Acesso Restrito'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLicenseOpen(false)}
                aria-label="Fechar janela"
                className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container p-gutter-md flex flex-col gap-gutter-xs">
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Status mensal
                </span>
                <span
                  className={`font-label text-label-sm ${
                    license.isLocked
                      ? 'text-light-error dark:text-dark-error'
                      : 'text-success'
                  }`}
                >
                  {license.isLocked ? 'Bloqueado' : 'Liberado'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Vencimento
                </span>
                <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  {license.expiryDate}
                </span>
              </div>
            </div>

            {isStaff ? (
              <>
                <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container p-gutter-md flex flex-col gap-gutter-xs">
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Conectado como{' '}
                    <strong className="text-light-on-surface dark:text-dark-on-surface">
                      {isAdmin ? `Administrador: ${ADMIN_NAME}` : 'Vendedora Raquel'}
                    </strong>
                  </span>
                  <span className="font-mono text-body-sm text-accent truncate">
                    {isAdmin ? userEmail : 'Acesso ao aplicativo e pedidos'}
                  </span>
                </div>

                {(isAdmin || license.isLocked) && (
                  <>
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="license-key-input"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Senha de liberação mensal (Admin. {ADMIN_NAME})
                      </label>
                      <input
                        id="license-key-input"
                        type="text"
                        maxLength={40}
                        value={licenseInput}
                        onChange={(e) => setLicenseInput(e.target.value)}
                        placeholder="Digite a senha de liberação"
                        className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface uppercase focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                      />
                    </div>

                    {isAdmin && (
                      <div className="grid grid-cols-2 gap-gutter-sm">
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor="modal-admin-date"
                            className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          >
                            Data do vencimento
                          </label>
                          <input
                            id="modal-admin-date"
                            type="text"
                            maxLength={10}
                            value={adminDateInput}
                            onChange={(e) => setAdminDateInput(e.target.value)}
                            placeholder="DD/MM/AAAA"
                            className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                          />
                        </div>
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor="modal-admin-time"
                            className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          >
                            Hora do vencimento
                          </label>
                          <input
                            id="modal-admin-time"
                            type="text"
                            maxLength={5}
                            value={adminTimeInput}
                            onChange={(e) => setAdminTimeInput(e.target.value)}
                            placeholder="HH:mm"
                            className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {licenseFeedback && (
                      <p
                        className={`font-body text-body-sm ${
                          licenseFeedback.type === 'success'
                            ? 'text-success'
                            : 'text-light-error dark:text-dark-error'
                        }`}
                      >
                        {licenseFeedback.text}
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleRenewSubmit()}
                      className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container py-2.5 font-label text-label-lg cursor-pointer hover:opacity-95"
                    >
                      {isAdmin ? 'Salvar senha e vencimento' : 'Validar e liberar'}
                    </button>
                  </>
                )}

                <div className={`grid ${isAdmin ? 'grid-cols-3' : 'grid-cols-2'} gap-gutter-sm`}>
                  <button
                    type="button"
                    onClick={() => {
                      setLicenseOpen(false);
                      onOpenVendorPanel('orders');
                    }}
                    className="rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface py-2 font-label text-label-sm cursor-pointer"
                  >
                    {isAdmin ? 'Painel' : 'Ver Pedidos'}
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setLicenseOpen(false);
                        onOpenVendorPanel('team');
                      }}
                      className="rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-accent py-2 font-label text-label-sm cursor-pointer"
                    >
                      Acessos
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant py-2 font-label text-label-sm cursor-pointer"
                  >
                    Sair
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-gutter-md">
                {/* Split Access Tabs: Área do Vendedor vs Área do Administrador */}
                <div
                  role="tablist"
                  aria-label="Tipo de acesso"
                  className="grid grid-cols-2 gap-1 p-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={accessMode === 'vendedor'}
                    onClick={() => {
                      setAccessMode('vendedor');
                      setLocalLoginError('');
                    }}
                    className={`rounded-full py-1.5 font-label text-label-sm cursor-pointer transition-colors ${
                      accessMode === 'vendedor'
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    Área da Vendedora
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={accessMode === 'admin'}
                    onClick={() => {
                      setAccessMode('admin');
                      setLocalLoginError('');
                    }}
                    className={`rounded-full py-1.5 font-label text-label-sm cursor-pointer transition-colors ${
                      accessMode === 'admin'
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    Admin • {ADMIN_NAME}
                  </button>
                </div>

                {accessMode === 'vendedor' ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setLocalLoginError('');
                      if (vendorPassInput.trim().length < 4) {
                        setLocalLoginError(
                          'Informe a senha de liberação mensal (mínimo 4 caracteres).',
                        );
                        return;
                      }
                      const ok = await onSignInVendor(vendorPassInput);
                      if (ok) {
                        setVendorPassInput('');
                        setLicenseOpen(false);
                      }
                    }}
                    className="flex flex-col gap-gutter-sm"
                  >
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Acesso da vendedora ao aplicativo e aos pedidos usando somente a{' '}
                      <strong className="text-light-on-surface dark:text-dark-on-surface">
                        senha de liberação mensal
                      </strong>{' '}
                      criada pelo Administrador{' '}
                      <strong className="text-light-on-surface dark:text-dark-on-surface">
                        {ADMIN_NAME}
                      </strong>
                      .
                    </p>

                    {!supabaseConfigured && (
                      <p className="font-body text-body-sm text-accent">
                        Conexão Supabase pendente neste servidor: configure SUPABASE_URL e SUPABASE_SECRET_KEY nas variáveis de ambiente para sincronizar a senha mensal e os pedidos.
                      </p>
                    )}

                    {!vendorPasswordConfigured && (
                      <p className="font-body text-body-sm text-accent">
                        Nenhuma senha de liberação mensal configurada no momento.
                      </p>
                    )}

                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="vendor-password-input"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Senha de Liberação Mensal
                      </label>
                      <div className="relative">
                        <input
                          id="vendor-password-input"
                          type={showVendorPass ? 'text' : 'password'}
                          autoComplete="current-password"
                          maxLength={64}
                          value={vendorPassInput}
                          onChange={(e) => {
                            setVendorPassInput(e.target.value);
                            if (localLoginError) setLocalLoginError('');
                          }}
                          placeholder="Digite a senha de liberação mensal"
                          className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant pl-3 pr-10 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface uppercase placeholder:normal-case placeholder:font-body placeholder:text-body-md focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowVendorPass((v) => !v)}
                          aria-label={showVendorPass ? 'Ocultar senha' : 'Mostrar senha'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            {showVendorPass ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {(localLoginError || authError) && (
                      <p className="font-body text-body-sm text-light-error dark:text-dark-error">
                        {localLoginError || authError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container py-2.5 font-label text-label-lg flex items-center justify-center gap-gutter-xs cursor-pointer hover:opacity-95 disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        vpn_key
                      </span>
                      <span>
                        {authLoading ? 'Validando...' : 'Liberar e Entrar nos Pedidos'}
                      </span>
                    </button>
                  </form>
                ) : (
                  <div className="flex flex-col gap-gutter-md">
                    <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 flex items-center gap-2">
                      <span
                        className="material-symbols-outlined text-[18px] text-accent shrink-0"
                        aria-hidden="true"
                      >
                        admin_panel_settings
                      </span>
                      <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                        Administrador: {ADMIN_NAME}
                      </span>
                    </div>

                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Área exclusiva do Administrador {ADMIN_NAME} para criar a senha de liberação mensal, definir o vencimento da licença e gerenciar acessos.
                    </p>

                    {userEmail && (
                      <div className="rounded-md bg-light-error-container dark:bg-dark-error-container border border-light-error dark:border-dark-error p-gutter-md flex flex-col gap-1">
                        <span className="font-label text-label-sm text-light-on-error-container dark:text-dark-on-error-container">
                          Acesso exclusivo do Administrador
                        </span>
                        <span className="font-body text-body-sm text-light-on-error-container dark:text-dark-on-error-container break-all">
                          A conta {userEmail} não possui permissão de Administrador.
                        </span>
                      </div>
                    )}

                    {passwordRecoveryMode ? (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setLocalLoginError('');
                          if (newRecoveryPassInput.length < 6) {
                            setLocalLoginError('A nova senha deve ter pelo menos 6 caracteres.');
                            return;
                          }
                          const ok = await onCompletePasswordRecovery(newRecoveryPassInput);
                          if (ok) {
                            setNewRecoveryPassInput('');
                            setLicenseOpen(false);
                          }
                        }}
                        className="flex flex-col gap-gutter-sm"
                      >
                        <div className="flex flex-col gap-gutter-xs">
                          <label
                            htmlFor="admin-recovery-pass"
                            className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          >
                            Nova senha do Administrador
                          </label>
                          <input
                            id="admin-recovery-pass"
                            type="password"
                            autoComplete="new-password"
                            maxLength={72}
                            value={newRecoveryPassInput}
                            onChange={(e) => {
                              setNewRecoveryPassInput(e.target.value);
                              if (localLoginError) setLocalLoginError('');
                            }}
                            placeholder="Mínimo 6 caracteres"
                            className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                          />
                        </div>
                        {(localLoginError || authError) && (
                          <p className="font-body text-body-sm text-light-error dark:text-dark-error">
                            {localLoginError || authError}
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={authLoading}
                          className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container py-2.5 font-label text-label-lg cursor-pointer hover:opacity-95 disabled:opacity-50"
                        >
                          {authLoading ? 'Salvando...' : 'Salvar nova senha'}
                        </button>
                      </form>
                    ) : userEmail ? (
                      <div className="flex flex-col gap-gutter-sm">
                        {(localLoginError || authError) && (
                          <p className="font-body text-body-sm text-light-error dark:text-dark-error">
                            {localLoginError || authError}
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={authLoading}
                          onClick={() => void onSignOut()}
                          className="w-full rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface py-2.5 font-label text-label-sm cursor-pointer"
                        >
                          Sair e tentar outra conta
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-gutter-sm">
                        <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                          <button
                            type="button"
                            onClick={() => {
                              setAdminLoginMethod('password');
                              setLocalLoginError('');
                            }}
                            className={`rounded-full py-1.5 font-label text-label-sm cursor-pointer transition-colors ${
                              adminLoginMethod === 'password'
                                ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                            }`}
                          >
                            Senha do Admin
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdminLoginMethod('supabase');
                              setLocalLoginError('');
                            }}
                            className={`rounded-full py-1.5 font-label text-label-sm cursor-pointer transition-colors ${
                              adminLoginMethod === 'supabase'
                                ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                            }`}
                          >
                            E-mail Supabase
                          </button>
                        </div>

                        {adminLoginMethod === 'password' ? (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              setLocalLoginError('');
                              if (adminOnlyPassInput.length < 4) {
                                setLocalLoginError(
                                  adminPasswordConfigured
                                    ? 'Informe a senha do Administrador.'
                                    : 'Crie uma senha com pelo menos 4 caracteres.',
                                );
                                return;
                              }
                              const ok = adminPasswordConfigured
                                ? await onSignInAdminPassword(adminOnlyPassInput)
                                : await onBootstrapAdminPassword(adminOnlyPassInput);
                              if (ok) {
                                setAdminOnlyPassInput('');
                                setLicenseOpen(false);
                              }
                            }}
                            className="flex flex-col gap-gutter-sm"
                          >
                            {!adminPasswordConfigured && (
                              <p className="font-body text-body-sm text-accent">
                                Primeiro acesso: defina abaixo a senha inicial do Administrador {ADMIN_NAME}.
                              </p>
                            )}

                            <div className="flex flex-col gap-gutter-xs">
                              <label
                                htmlFor="admin-only-password-input"
                                className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                              >
                                {adminPasswordConfigured
                                  ? 'Senha do Administrador'
                                  : 'Criar senha inicial do Administrador'}
                              </label>
                              <div className="relative">
                                <input
                                  id="admin-only-password-input"
                                  type={showAdminOnlyPass ? 'text' : 'password'}
                                  autoComplete={adminPasswordConfigured ? 'current-password' : 'new-password'}
                                  maxLength={72}
                                  value={adminOnlyPassInput}
                                  onChange={(e) => {
                                    setAdminOnlyPassInput(e.target.value);
                                    if (localLoginError) setLocalLoginError('');
                                  }}
                                  placeholder={
                                    adminPasswordConfigured
                                      ? 'Digite a senha do administrador'
                                      : 'Escolha a senha do administrador'
                                  }
                                  className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant pl-3 pr-10 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowAdminOnlyPass((v) => !v)}
                                  aria-label={showAdminOnlyPass ? 'Ocultar senha' : 'Mostrar senha'}
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                                >
                                  <span
                                    className="material-symbols-outlined text-[18px]"
                                    aria-hidden="true"
                                  >
                                    {showAdminOnlyPass ? 'visibility_off' : 'visibility'}
                                  </span>
                                </button>
                              </div>
                            </div>

                            {(localLoginError || authError) && (
                              <p className="font-body text-body-sm text-light-error dark:text-dark-error">
                                {localLoginError || authError}
                              </p>
                            )}

                            <button
                              type="submit"
                              disabled={authLoading}
                              className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container py-2.5 font-label text-label-lg flex items-center justify-center gap-gutter-xs cursor-pointer hover:opacity-95 disabled:opacity-50"
                            >
                              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                                admin_panel_settings
                              </span>
                              <span>
                                {authLoading
                                  ? 'Verificando...'
                                  : adminPasswordConfigured
                                    ? 'Entrar como Administrador'
                                    : 'Criar senha e entrar'}
                              </span>
                            </button>
                          </form>
                        ) : (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              setLocalLoginError('');
                              const cleanEmail = adminEmailInput.trim().toLowerCase();
                              if (!cleanEmail || !cleanEmail.includes('@')) {
                                setLocalLoginError('Informe o e-mail do administrador.');
                                return;
                              }
                              if (adminAuthAction === 'reset') {
                                await onResetAdminPassword(cleanEmail);
                                return;
                              }
                              if (adminPassInput.length < 6) {
                                setLocalLoginError('A senha deve ter pelo menos 6 caracteres.');
                                return;
                              }
                              if (adminAuthAction === 'signup') {
                                const ok = await onSignUpAdmin(cleanEmail, adminPassInput);
                                if (ok) {
                                  setAdminPassInput('');
                                  setLicenseOpen(false);
                                }
                                return;
                              }
                              const ok = await onSignInAdmin(cleanEmail, adminPassInput);
                              if (ok) {
                                setAdminPassInput('');
                                setLicenseOpen(false);
                              }
                            }}
                            className="flex flex-col gap-gutter-sm"
                          >
                            <div className="flex items-center gap-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant pb-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdminAuthAction('signin');
                                  setLocalLoginError('');
                                }}
                                className={`font-label text-label-sm cursor-pointer transition-colors ${
                                  adminAuthAction === 'signin'
                                    ? 'text-accent'
                                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                                }`}
                              >
                                Entrar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdminAuthAction('signup');
                                  setLocalLoginError('');
                                }}
                                className={`font-label text-label-sm cursor-pointer transition-colors ${
                                  adminAuthAction === 'signup'
                                    ? 'text-accent'
                                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                                }`}
                              >
                                Primeiro acesso
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdminAuthAction('reset');
                                  setLocalLoginError('');
                                }}
                                className={`font-label text-label-sm cursor-pointer transition-colors ${
                                  adminAuthAction === 'reset'
                                    ? 'text-accent'
                                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                                }`}
                              >
                                Esqueci a senha
                              </button>
                            </div>

                            <div className="flex flex-col gap-gutter-xs">
                              <label
                                htmlFor="admin-email-input"
                                className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                              >
                                E-mail do Administrador
                              </label>
                              <input
                                id="admin-email-input"
                                type="email"
                                autoComplete="email"
                                maxLength={160}
                                value={adminEmailInput}
                                onChange={(e) => {
                                  setAdminEmailInput(e.target.value);
                                  if (localLoginError) setLocalLoginError('');
                                }}
                                placeholder="seu-email@exemplo.com"
                                className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                              />
                            </div>

                            {adminAuthAction !== 'reset' && (
                              <div className="flex flex-col gap-gutter-xs">
                                <label
                                  htmlFor="admin-password-input"
                                  className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                                >
                                  {adminAuthAction === 'signup'
                                    ? 'Crie uma senha (mínimo 6 caracteres)'
                                    : 'Senha'}
                                </label>
                                <div className="relative">
                                  <input
                                    id="admin-password-input"
                                    type={showAdminPass ? 'text' : 'password'}
                                    autoComplete={
                                      adminAuthAction === 'signup'
                                        ? 'new-password'
                                        : 'current-password'
                                    }
                                    maxLength={72}
                                    value={adminPassInput}
                                    onChange={(e) => {
                                      setAdminPassInput(e.target.value);
                                      if (localLoginError) setLocalLoginError('');
                                    }}
                                    placeholder="Digite sua senha"
                                    className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant pl-3 pr-10 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowAdminPass((v) => !v)}
                                    aria-label={showAdminPass ? 'Ocultar senha' : 'Mostrar senha'}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                                  >
                                    <span
                                      className="material-symbols-outlined text-[18px]"
                                      aria-hidden="true"
                                    >
                                      {showAdminPass ? 'visibility_off' : 'visibility'}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {adminNotice && (
                              <p className="font-body text-body-sm text-success">{adminNotice}</p>
                            )}

                            {(localLoginError || authError) && (
                              <p className="font-body text-body-sm text-light-error dark:text-dark-error">
                                {localLoginError || authError}
                              </p>
                            )}

                            <button
                              type="submit"
                              disabled={authLoading}
                              className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container py-2.5 font-label text-label-lg flex items-center justify-center gap-gutter-xs cursor-pointer hover:opacity-95 disabled:opacity-50"
                            >
                              <span
                                className="material-symbols-outlined text-[18px]"
                                aria-hidden="true"
                              >
                                admin_panel_settings
                              </span>
                              <span>
                                {authLoading
                                  ? 'Verificando...'
                                  : adminAuthAction === 'signup'
                                    ? 'Criar acesso no Supabase'
                                    : adminAuthAction === 'reset'
                                      ? 'Enviar link de redefinição'
                                      : 'Entrar como Administrador'}
                              </span>
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
