import { useEffect, useMemo, useState } from 'react';
import {
  ADMIN_EMAIL,
  ADMIN_NAME,
  CATEGORY_META,
  MENU_ITEMS,
  formatBRL,
  formatDateTimeBR,
  isValidDateTimeBR,
  type LicenseState,
  type Order,
  type StaffRoleEntry,
  type UserRole,
} from '../data/menuData';

function extractPhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

function buildTelHref(phone: string): string | null {
  const digits = extractPhoneDigits(phone);
  if (digits.length < 8) return null;
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    return `tel:+55${digits}`;
  }
  return `tel:+${digits}`;
}

function buildWhatsAppHref(phone: string, customerName: string, orderId: string): string | null {
  const digits = extractPhoneDigits(phone);
  if (digits.length < 10) return null;
  const e164Digits =
    (digits.length === 12 || digits.length === 13) && digits.startsWith('55')
      ? digits
      : `55${digits}`;
  const msg = `Olá ${customerName}! Aqui é da Raquel Hamburgueria sobre o seu pedido ${orderId}.`;
  return `https://wa.me/${e164Digits}?text=${encodeURIComponent(msg)}`;
}

interface VendorViewProps {
  userRole: UserRole;
  userEmail: string | null;
  requestedTab?: 'orders' | 'menu' | 'team';
  onTabChange?: (tab: 'orders' | 'menu' | 'team') => void;
  storeOpen: boolean;
  onToggleStore: () => Promise<void>;
  license: LicenseState;
  onToggleLockSim: () => Promise<void>;
  onSaveAdminLicense: (newKey: string, newExpiry: string) => Promise<void>;
  onClearLicenseKeyOverride?: () => Promise<void>;
  licenseKeyInDb?: boolean;
  envLicenseKeyConfigured?: boolean;
  onUnlockWithKey: (enteredKey: string) => Promise<{ ok: boolean; error?: string }>;
  ordersToday: number;
  revenueToday: number;
  orders: Order[];
  onAdvanceOrder: (orderId: string) => Promise<void>;
  pausedIds: string[];
  onToggleItemAvailability: (itemId: string) => Promise<void>;
  staffRoles: StaffRoleEntry[];
  adminVendorPasswordSet?: boolean;
  onUpdateVendorPassword?: (password: string) => Promise<void>;
  onResetVendorPasswordOverride?: () => Promise<void>;
  onUpdateAdminPassword: (password: string) => Promise<void>;
  onAddGoogleStaffAccess: (payload: {
    name: string;
    email: string;
    role: 'vendedor' | 'administrador';
  }) => Promise<void>;
  onRemoveStaffRole: (email: string) => Promise<void>;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onResetMetrics: () => Promise<void>;
  supabaseNeedsSchema?: boolean;
  compactWidth?: boolean;
}

export function VendorView({
  userRole,
  userEmail,
  requestedTab = 'orders',
  onTabChange,
  storeOpen,
  onToggleStore,
  license,
  onToggleLockSim,
  onSaveAdminLicense,
  onClearLicenseKeyOverride,
  licenseKeyInDb = false,
  envLicenseKeyConfigured = false,
  onUnlockWithKey,
  ordersToday,
  revenueToday,
  orders,
  onAdvanceOrder,
  pausedIds,
  onToggleItemAvailability,
  staffRoles,
  onUpdateAdminPassword,
  onAddGoogleStaffAccess,
  onRemoveStaffRole,
  soundEnabled = true,
  onToggleSound,
  onResetMetrics,
  supabaseNeedsSchema = false,
  compactWidth = false,
}: VendorViewProps) {
  const isAdmin = userRole === 'administrador';
  const [activeTab, setActiveTab] = useState<'orders' | 'menu' | 'team'>(
    requestedTab === 'team' && isAdmin ? 'team' : requestedTab,
  );
  const [passwordInput, setPasswordInput] = useState('');
  const [vendorStatusMsg, setVendorStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [adminDateInput, setAdminDateInput] = useState(
    license.expiryDate.split(' ')[0] || '10/12/2026',
  );
  const [adminTimeInput, setAdminTimeInput] = useState(
    license.expiryDate.split(' ')[1] || '23:59',
  );
  const [nowLabel, setNowLabel] = useState(() => formatDateTimeBR(new Date()));
  const [adminLicenseMsg, setAdminLicenseMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setAdminKeyInput('');
  }, [license.currentKey]);

  useEffect(() => {
    const [d, t] = license.expiryDate.split(' ');
    if (d) setAdminDateInput(d);
    setAdminTimeInput(t || '23:59');
  }, [license.expiryDate]);

  useEffect(() => {
    if (!isAdmin) {
      setActiveTab('orders');
    } else {
      setActiveTab(requestedTab);
    }
  }, [requestedTab, isAdmin]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowLabel(formatDateTimeBR(new Date()));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const [staffCreateMode, setStaffCreateMode] = useState<'vendedor' | 'administrador'>('vendedor');
  const [staffNameInput, setStaffNameInput] = useState('');
  const [vendorQuickPass, setVendorQuickPass] = useState('');
  const [showVendorQuickPass, setShowVendorQuickPass] = useState(false);
  const [adminOnlyNewPass, setAdminOnlyNewPass] = useState('');
  const [showAdminOnlyNewPass, setShowAdminOnlyNewPass] = useState(false);
  const [staffEmailInput, setStaffEmailInput] = useState('');
  const [googleRoleSelect, setGoogleRoleSelect] = useState<'vendedor' | 'administrador'>('vendedor');
  const [staffFeedback, setStaffFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [savingStaff, setSavingStaff] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );
  const [copiedPhoneOrderId, setCopiedPhoneOrderId] = useState<string | null>(null);
  const [confirmingResetMetrics, setConfirmingResetMetrics] = useState(false);
  const [resettingMetrics, setResettingMetrics] = useState(false);
  const [resetMetricsError, setResetMetricsError] = useState('');

  const handleConfirmResetMetrics = async () => {
    setResetMetricsError('');
    setResettingMetrics(true);
    try {
      await onResetMetrics();
      setConfirmingResetMetrics(false);
    } catch (error) {
      setResetMetricsError(
        error instanceof Error ? error.message : 'Não foi possível zerar os dados.',
      );
    } finally {
      setResettingMetrics(false);
    }
  };

  const handleCopyCustomerPhone = async (orderId: string, phone: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(phone);
        setCopiedPhoneOrderId(orderId);
        window.setTimeout(() => {
          setCopiedPhoneOrderId((prev) => (prev === orderId ? null : prev));
        }, 2000);
      }
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const handleRequestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
    } catch {
      // Ignore notification permission errors
    }
  };

  const selectTab = (tab: 'orders' | 'menu' | 'team') => {
    if (!isAdmin && tab !== 'orders') return;
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const [ordersView, setOrdersView] = useState<'recebidos' | 'arquivados'>('recebidos');

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== 'Pronto'),
    [orders],
  );

  const archivedOrders = useMemo(
    () => orders.filter((o) => o.status === 'Pronto'),
    [orders],
  );

  const activeOrdersCount = activeOrders.length;
  const visibleOrders = ordersView === 'recebidos' ? activeOrders : archivedOrders;

  const categoryLabelMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of CATEGORY_META) {
      map[c.id] = c.label;
    }
    return map;
  }, []);

  const handleValidateVendorKey = async () => {
    if (!passwordInput.trim()) {
      setVendorStatusMsg({
        type: 'error',
        text: 'Digite a senha de liberação fornecida pelo administrador.',
      });
      return;
    }
    const result = await onUnlockWithKey(passwordInput);
    if (result.ok) {
      setVendorStatusMsg({
        type: 'success',
        text: `Licença liberada com sucesso até ${license.expiryDate}.`,
      });
      setPasswordInput('');
    } else {
      setVendorStatusMsg({
        type: 'error',
        text:
          result.error ||
          'Senha incorreta. Solicite a senha de liberação ao administrador.',
      });
    }
  };

  const handleSaveAdminConfig = async () => {
    const cleanKey = adminKeyInput.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const combinedExpiry = `${adminDateInput.trim()} ${adminTimeInput.trim()}`;
    if (cleanKey.length < 4) {
      setAdminLicenseMsg({
        type: 'error',
        text: 'A senha de liberação deve ter pelo menos 4 caracteres (letras, números ou hífen).',
      });
      return;
    }
    if (!isValidDateTimeBR(combinedExpiry)) {
      setAdminLicenseMsg({
        type: 'error',
        text: 'Informe a data (DD/MM/AAAA) e a hora (HH:mm) válidas.',
      });
      return;
    }
    try {
      await onSaveAdminLicense(cleanKey, combinedExpiry);
      setAdminKeyInput(cleanKey);
      setAdminLicenseMsg({
        type: 'success',
        text: `Senha de liberação ${cleanKey} e vencimento ${combinedExpiry} salvos para o Painel do Vendedor.`,
      });
    } catch (error) {
      setAdminLicenseMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível salvar a licença.',
      });
    }
  };

  const handleClearLicenseOverrideClick = async () => {
    if (!onClearLicenseKeyOverride) return;
    try {
      await onClearLicenseKeyOverride();
      setAdminKeyInput('');
      setAdminLicenseMsg({
        type: 'success',
        text: envLicenseKeyConfigured
          ? 'Senha personalizada removida. A senha configurada nos Secrets do AI Studio está ativa agora.'
          : 'Senha personalizada removida. Defina uma senha nos Secrets ou acima para liberar o Painel do Vendedor.',
      });
    } catch (error) {
      setAdminLicenseMsg({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Não foi possível restaurar a senha dos Secrets.',
      });
    }
  };

  const handleUpdateVendorQuickPasswordClick = async () => {
    const cleanKey = vendorQuickPass.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (cleanKey.length < 4) {
      setStaffFeedback({
        type: 'error',
        text: 'A senha da Vendedora deve ter pelo menos 4 caracteres (letras, números ou hífen).',
      });
      return;
    }

    const fallbackExpiry = `${adminDateInput.trim()} ${adminTimeInput.trim()}`;
    const targetExpiry = isValidDateTimeBR(license.expiryDate)
      ? license.expiryDate
      : isValidDateTimeBR(fallbackExpiry)
        ? fallbackExpiry
        : '31/12/2026 23:59';

    setStaffFeedback(null);
    setSavingStaff(true);
    try {
      await onSaveAdminLicense(cleanKey, targetExpiry);
      setVendorQuickPass('');
      setStaffFeedback({
        type: 'success',
        text: `Senha da Vendedora atualizada para ${cleanKey} no Supabase (vencimento ${targetExpiry}).`,
      });
    } catch (error) {
      setStaffFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Não foi possível atualizar a senha da Vendedora.',
      });
    } finally {
      setSavingStaff(false);
    }
  };

  const handleUpdateAdminPasswordClick = async () => {
    const password = adminOnlyNewPass.trim();
    if (password.length < 4) {
      setStaffFeedback({
        type: 'error',
        text: 'A senha do Administrador deve ter pelo menos 4 caracteres.',
      });
      return;
    }

    setStaffFeedback(null);
    setSavingStaff(true);
    try {
      await onUpdateAdminPassword(password);
      setAdminOnlyNewPass('');
      setStaffFeedback({
        type: 'success',
        text: 'Senha do Administrador atualizada no Supabase com sucesso!',
      });
    } catch (error) {
      setStaffFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Não foi possível atualizar a senha do Administrador.',
      });
    } finally {
      setSavingStaff(false);
    }
  };

  const handleCreateGoogleStaff = async () => {
    const email = staffEmailInput.trim().toLowerCase();
    const name = staffNameInput.trim();
    if (!name) {
      setStaffFeedback({ type: 'error', text: 'Informe o nome do usuário.' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStaffFeedback({ type: 'error', text: 'Informe um e-mail válido.' });
      return;
    }
    setStaffFeedback(null);
    setSavingStaff(true);
    try {
      await onAddGoogleStaffAccess({ name, email, role: googleRoleSelect });
      setStaffEmailInput('');
      setStaffNameInput('');
      setStaffFeedback({
        type: 'success',
        text: `${googleRoleSelect === 'administrador' ? 'Administrador' : 'Vendedor'} ${email} autorizado.`,
      });
    } catch {
      setStaffFeedback({
        type: 'error',
        text: 'Não foi possível salvar esta conta. Verifique as permissões.',
      });
    } finally {
      setSavingStaff(false);
    }
  };

  const containerMaxWidth = compactWidth ? 'max-w-[460px]' : 'max-w-[430px] lg:max-w-5xl';

  const displayAccount = userEmail;

  return (
    <div
      className={`min-h-[calc(100vh-49px)] w-full ${containerMaxWidth} mx-auto bg-light-surface dark:bg-dark-surface flex flex-col relative pb-10 transition-colors`}
    >
      {/* Top Vendor Header */}
      <header className="sticky top-0 z-30 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-md border-b border-light-outline-variant dark:border-dark-outline-variant px-page-margin py-gutter-md flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-md min-w-0">
          <div className="w-10 h-10 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              storefront
            </span>
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-headline-lg-mobile text-light-on-surface dark:text-dark-on-surface tracking-tight uppercase leading-none truncate">
              {isAdmin ? 'RAQUEL • ADMINISTRAÇÃO' : 'RAQUEL • PEDIDOS'}
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {isAdmin
                ? `Administrador: ${ADMIN_NAME} • ${displayAccount}`
                : 'Vendedora Raquel • Aplicativo e Pedidos'}
            </p>
          </div>
        </div>

        {/* Store Open/Closed Toggle */}
        <button
          type="button"
          onClick={() => void onToggleStore()}
          aria-pressed={storeOpen}
          className="inline-flex items-center gap-gutter-xs rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-gutter-xs min-h-[36px] text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high shrink-0 cursor-pointer"
        >
          <span
            className={`inline-block w-2 h-2 rounded-full ${
              storeOpen
                ? 'bg-success'
                : 'bg-light-primary-container dark:bg-dark-primary-container'
            }`}
          />
          <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
            {storeOpen ? 'Aberta' : 'Fechada'}
          </span>
        </button>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 flex flex-col gap-gutter-xl px-page-margin pt-gutter-lg ${
          compactWidth ? '' : 'lg:grid lg:grid-cols-12 lg:items-start lg:gap-gutter-xl'
        }`}
      >
        {supabaseNeedsSchema && isAdmin && (
          <div
            role="status"
            className="lg:col-span-12 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-gutter-lg py-gutter-md flex items-start gap-gutter-sm text-light-on-surface dark:text-dark-on-surface"
          >
            <span className="material-symbols-outlined text-[20px] text-accent shrink-0 mt-0.5" aria-hidden="true">
              database
            </span>
            <p className="font-body text-body-sm">
              Supabase conectado. Execute o script <span className="font-mono">supabase/schema.sql</span> no SQL Editor do Supabase para salvar pedidos e configurações permanentemente no banco.
            </p>
          </div>
        )}
        {/* Left Column on Desktop: License Card + Today Metrics */}
        <div
          className={`flex flex-col gap-gutter-xl ${
            compactWidth ? '' : 'lg:col-span-5'
          }`}
        >
          {/* Monthly Developer License Card (Full for Admin; Unlock-only / compact status for Vendedora) */}
          {(isAdmin || license.isLocked) ? (
            <section aria-label="Licença mensal do desenvolvedor">
              <article className="rounded-lg bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
                <div className="flex items-start justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    <div className="w-9 h-9 rounded-md bg-light-surface-container dark:bg-dark-surface-container flex items-center justify-center shrink-0">
                      <span
                        className={`material-symbols-outlined text-[20px] ${
                          license.isLocked
                            ? 'text-light-error dark:text-dark-error'
                            : 'text-success'
                        }`}
                        aria-hidden="true"
                      >
                        {license.isLocked ? 'lock' : 'verified_user'}
                      </span>
                    </div>
                    <div>
                      <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                        Licença Mensal
                      </h2>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {license.isLocked
                          ? 'Licença mensal expirada ou bloqueada'
                          : `Liberada pelo Administrador ${ADMIN_NAME}`}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full px-gutter-md py-gutter-xs ${
                      license.isLocked
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'bg-success text-on-success'
                    }`}
                  >
                    <span className="font-label text-label-sm">
                      {license.isLocked ? 'Bloqueada' : 'Ativa'}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-gutter-sm rounded-md bg-light-surface-container dark:bg-dark-surface-container p-gutter-md">
                  <div>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                      Vencimento
                    </span>
                    <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {license.expiryDate}
                    </span>
                  </div>
                  {isAdmin ? (
                    <div>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                        Senha mensal
                      </span>
                      <span className="font-mono text-mono-md text-accent tabular-nums break-all">
                        {license.currentKey
                          ? licenseKeyInDb
                            ? 'Definida (Painel)'
                            : 'Ativa (Secrets)'
                          : 'Não definida'}
                      </span>
                    </div>
                  ) : (
                    <div>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                        Data e hora atual
                      </span>
                      <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                        {nowLabel}
                      </span>
                    </div>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex items-center justify-between text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span>Data e hora atual</span>
                    <span className="font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {nowLabel}
                    </span>
                  </div>
                )}

                {isAdmin ? (
                  <div className="flex flex-col gap-gutter-sm">
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="admin-license-key"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Senha de liberação mensal (acesso da Vendedora)
                      </label>
                      <input
                        id="admin-license-key"
                        type="text"
                        maxLength={40}
                        value={adminKeyInput}
                        onChange={(e) => {
                          setAdminKeyInput(e.target.value);
                          if (adminLicenseMsg) setAdminLicenseMsg(null);
                        }}
                        placeholder="Crie a senha mensal de liberação"
                        className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface uppercase focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                      />
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Única senha exigida para a vendedora acessar o aplicativo e os pedidos.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-gutter-sm">
                      <div className="flex flex-col gap-gutter-xs">
                        <label
                          htmlFor="admin-license-date"
                          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Data do vencimento
                        </label>
                        <input
                          id="admin-license-date"
                          type="text"
                          maxLength={10}
                          value={adminDateInput}
                          onChange={(e) => {
                            setAdminDateInput(e.target.value);
                            if (adminLicenseMsg) setAdminLicenseMsg(null);
                          }}
                          placeholder="DD/MM/AAAA"
                          className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-col gap-gutter-xs">
                        <label
                          htmlFor="admin-license-time"
                          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Hora do vencimento
                        </label>
                        <input
                          id="admin-license-time"
                          type="text"
                          maxLength={5}
                          value={adminTimeInput}
                          onChange={(e) => {
                            setAdminTimeInput(e.target.value);
                            if (adminLicenseMsg) setAdminLicenseMsg(null);
                          }}
                          placeholder="HH:mm"
                          className="w-full rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSaveAdminConfig()}
                      className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-gutter-sm font-label text-label-lg transition-transform duration-150 active:scale-95 hover:opacity-90 cursor-pointer"
                    >
                      Salvar senha mensal e vencimento
                    </button>
                    {licenseKeyInDb && onClearLicenseKeyOverride && (
                      <button
                        type="button"
                        onClick={() => void handleClearLicenseOverrideClick()}
                        className="text-left font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant underline cursor-pointer"
                      >
                        Usar senha dos Secrets do AI Studio (remover senha salva aqui)
                      </button>
                    )}
                    {adminLicenseMsg && (
                      <p
                        className={`font-body text-body-sm ${
                          adminLicenseMsg.type === 'success'
                            ? 'text-success'
                            : 'text-light-error dark:text-dark-error'
                        }`}
                      >
                        {adminLicenseMsg.text}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="dev-password-input"
                      className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Senha de liberação mensal (Admin. {ADMIN_NAME})
                    </label>
                    <div className="flex items-center gap-gutter-sm">
                      <input
                        id="dev-password-input"
                        type="text"
                        maxLength={40}
                        value={passwordInput}
                        onChange={(e) => {
                          setPasswordInput(e.target.value);
                          if (vendorStatusMsg) setVendorStatusMsg(null);
                        }}
                        placeholder="Digite a senha de liberação"
                        className="flex-1 min-w-0 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface uppercase placeholder:normal-case placeholder:font-body placeholder:text-body-sm placeholder:text-light-outline dark:placeholder:text-dark-outline focus:border-light-primary-container dark:focus:border-dark-primary-container focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleValidateVendorKey()}
                        className="shrink-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-gutter-sm font-label transition-transform duration-150 active:scale-95 hover:opacity-90 cursor-pointer"
                      >
                        <span className="text-label-lg">Liberar</span>
                      </button>
                    </div>
                    {vendorStatusMsg && (
                      <p
                        className={`font-body text-body-sm ${
                          vendorStatusMsg.type === 'success'
                            ? 'text-success'
                            : 'text-light-error dark:text-dark-error'
                        }`}
                      >
                        {vendorStatusMsg.text}
                      </p>
                    )}
                  </div>
                )}

                {isAdmin && (
                  <div className="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant dark:border-dark-outline-variant">
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Testar estado de vencimento
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setVendorStatusMsg(null);
                        setAdminLicenseMsg(null);
                        void onToggleLockSim();
                      }}
                      className="font-label text-label-sm text-accent underline underline-offset-2 cursor-pointer"
                    >
                      {license.isLocked ? 'Voltar para ativa' : 'Simular bloqueio'}
                    </button>
                  </div>
                )}
              </article>
            </section>
          ) : (
            <div className="rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-gutter-lg py-gutter-md flex items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[18px] text-success shrink-0" aria-hidden="true">
                  verified_user
                </span>
                <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface truncate">
                  Acesso liberado até <strong className="font-mono">{license.expiryDate}</strong>
                </span>
              </div>
              <span className="font-label text-label-sm text-success shrink-0">Ativa</span>
            </div>
          )}

          {/* Today Metrics */}
          <section aria-label="Resumo de hoje" className="flex flex-col gap-gutter-sm">
            <div className="grid grid-cols-2 gap-gutter-md items-stretch">
              <article className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-xs h-full">
                <div className="flex items-center justify-between">
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Pedidos hoje
                  </span>
                  <span className="material-symbols-outlined text-[18px] text-accent" aria-hidden="true">
                    receipt_long
                  </span>
                </div>
                <span className="font-headline text-headline-lg-mobile text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  {ordersToday}
                </span>
              </article>

              {isAdmin ? (
                <article className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-xs h-full">
                  <div className="flex items-center justify-between">
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Faturamento
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
                      payments
                    </span>
                  </div>
                  <span className="font-headline text-headline-lg-mobile text-accent tabular-nums">
                    {formatBRL(revenueToday)}
                  </span>
                </article>
              ) : (
                <article className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col justify-between gap-gutter-xs h-full">
                  <div className="flex items-center justify-between">
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Em andamento
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
                      pending_actions
                    </span>
                  </div>
                  <span className="font-headline text-headline-lg-mobile text-accent tabular-nums">
                    {activeOrdersCount}
                  </span>
                </article>
              )}
            </div>

            {isAdmin && (
              !confirmingResetMetrics ? (
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    disabled={ordersToday === 0 && revenueToday === 0 && orders.length === 0}
                    onClick={() => {
                      setResetMetricsError('');
                      setConfirmingResetMetrics(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      restart_alt
                    </span>
                    <span>Zerar pedidos e faturamento</span>
                  </button>
                </div>
              ) : (
                <div className="rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-3 flex flex-col gap-2">
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                    Isso zera o número de pedidos, o faturamento e limpa os pedidos atuais. Deseja continuar?
                  </p>
                  {resetMetricsError && (
                    <p className="font-body text-body-sm text-light-error dark:text-dark-error">
                      {resetMetricsError}
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={resettingMetrics}
                      onClick={() => {
                        setConfirmingResetMetrics(false);
                        setResetMetricsError('');
                      }}
                      className="rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface cursor-pointer disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={resettingMetrics}
                      onClick={() => void handleConfirmResetMetrics()}
                      className="rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-3.5 py-1.5 font-label text-label-sm cursor-pointer hover:opacity-90 disabled:opacity-50"
                    >
                      {resettingMetrics ? 'Zerando...' : 'Confirmar zerar'}
                    </button>
                  </div>
                </div>
              )
            )}
          </section>
        </div>

        {/* Right Column on Desktop: Tabs (Admin) or Pedidos header (Vendedora) */}
        <section
          aria-label={isAdmin ? 'Gestão de pedidos e cardápio' : 'Pedidos do aplicativo'}
          className={`flex flex-col gap-gutter-md relative ${
            compactWidth ? '' : 'lg:col-span-7'
          }`}
        >
          {isAdmin ? (
            <div className="w-full">
              <div
                role="tablist"
                aria-label="Seções do administrador"
                className="grid grid-cols-3 gap-gutter-sm"
              >
                <button
                  type="button"
                  role="tab"
                  id="tab-orders"
                  aria-selected={activeTab === 'orders'}
                  aria-controls="panel-orders"
                  tabIndex={activeTab === 'orders' ? 0 : -1}
                  onClick={() => selectTab('orders')}
                  className={`rounded-full px-gutter-md py-gutter-sm font-label cursor-pointer transition-colors whitespace-nowrap ${
                    activeTab === 'orders'
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  <span className="text-label-lg">Recebidos ({activeOrdersCount})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-menu-mgmt"
                  aria-selected={activeTab === 'menu'}
                  aria-controls="panel-menu"
                  tabIndex={activeTab === 'menu' ? 0 : -1}
                  onClick={() => selectTab('menu')}
                  className={`rounded-full px-gutter-md py-gutter-sm font-label cursor-pointer transition-colors whitespace-nowrap ${
                    activeTab === 'menu'
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  <span className="text-label-lg">Cardápio</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-team-mgmt"
                  aria-selected={activeTab === 'team'}
                  aria-controls="panel-team"
                  tabIndex={activeTab === 'team' ? 0 : -1}
                  onClick={() => selectTab('team')}
                  className={`rounded-full px-gutter-md py-gutter-sm font-label cursor-pointer transition-colors whitespace-nowrap ${
                    activeTab === 'team'
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  <span className="text-label-lg">Admin • {ADMIN_NAME}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface uppercase">
                Pedidos ({activeOrdersCount})
              </h2>
            </div>
          )}

          {/* Locked Overlay Notice */}
          {license.isLocked && activeTab !== 'team' && (
            <div className="rounded-lg bg-light-error-container dark:bg-dark-error-container border border-light-error dark:border-dark-error p-gutter-lg flex flex-col items-center text-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-[32px] text-light-on-error-container dark:text-dark-on-error-container"
                aria-hidden="true"
              >
                lock
              </span>
              <h3 className="font-headline text-headline-md text-light-on-error-container dark:text-dark-on-error-container">
                Sistema bloqueado por vencimento
              </h3>
              <p className="font-body text-body-sm text-light-on-error-container dark:text-dark-on-error-container">
                Solicite a senha de liberação mensal ao Administrador {ADMIN_NAME} e insira ao lado para reativar pedidos e edição do cardápio.
              </p>
            </div>
          )}

          {/* Panel: Pedidos */}
          {activeTab === 'orders' && (
            <div
              role="tabpanel"
              id="panel-orders"
              aria-labelledby="tab-orders"
              className={`flex flex-col gap-gutter-md transition-opacity ${
                license.isLocked ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
              {/* Barra de recebimento em tempo real no app */}
              <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-success" />
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                    Recebendo pedidos em tempo real no app
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onToggleSound && (
                    <button
                      type="button"
                      onClick={onToggleSound}
                      aria-pressed={soundEnabled}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-label text-label-sm border cursor-pointer transition-colors ${
                        soundEnabled
                          ? 'bg-light-surface-container-high dark:bg-dark-surface-container-high border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface'
                          : 'bg-light-surface dark:bg-dark-surface border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        {soundEnabled ? 'volume_up' : 'volume_off'}
                      </span>
                      <span>{soundEnabled ? 'Som ativo' : 'Som mudo'}</span>
                    </button>
                  )}

                  {notifPermission === 'default' && (
                    <button
                      type="button"
                      onClick={() => void handleRequestNotifications()}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-label text-label-sm bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container cursor-pointer hover:opacity-90 transition-opacity"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        notifications
                      </span>
                      <span>Alertas no navegador</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Filtro Recebidos vs Arquivados */}
              <div className="grid grid-cols-2 gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => setOrdersView('recebidos')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 font-label text-label-md border cursor-pointer transition-colors ${
                    ordersView === 'recebidos'
                      ? 'bg-light-primary-container dark:bg-dark-primary-container border-transparent text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'bg-light-surface-container dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    inbox
                  </span>
                  <span>Recebidos ({activeOrders.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrdersView('arquivados')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 font-label text-label-md border cursor-pointer transition-colors ${
                    ordersView === 'arquivados'
                      ? 'bg-light-primary-container dark:bg-dark-primary-container border-transparent text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'bg-light-surface-container dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    inventory_2
                  </span>
                  <span>Arquivados ({archivedOrders.length})</span>
                </button>
              </div>

              {visibleOrders.length === 0 ? (
                <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                  <span
                    className="material-symbols-outlined text-[32px] text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    aria-hidden="true"
                  >
                    {ordersView === 'recebidos' ? 'inbox' : 'inventory_2'}
                  </span>
                  <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                    {ordersView === 'recebidos'
                      ? 'Nenhum pedido pendente em Recebidos'
                      : 'Nenhum pedido arquivado ainda'}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
                    {ordersView === 'recebidos'
                      ? 'Espaço livre para novos pedidos. Assim que novos pedidos chegarem, eles aparecerão aqui.'
                      : 'Quando você concluir um pedido em Recebidos, ele será arquivado automaticamente aqui.'}
                  </p>
                  {ordersView === 'recebidos' && archivedOrders.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setOrdersView('arquivados')}
                      className="mt-1 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface cursor-pointer hover:opacity-90 transition-opacity"
                    >
                      Ver arquivados ({archivedOrders.length})
                    </button>
                  )}
                </div>
              ) : (
                visibleOrders.map((order) => {
                  const isDone = order.status === 'Pronto';

                  const statusClass =
                    order.status === 'Novo'
                      ? 'bg-warning text-on-warning'
                      : order.status === 'Em preparo'
                        ? 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface'
                        : 'bg-success text-on-success';

                  const statusText = isDone ? 'Concluído • Arquivado' : order.status;

                  const actionLabel =
                    order.status === 'Novo'
                      ? 'Aceitar pedido'
                      : order.status === 'Em preparo'
                        ? 'Concluir e arquivar'
                        : 'Arquivado';

                  const itemLines = order.itemsSummary
                    .split(/\s*•\s*|\s*,\s*/)
                    .map((s) => s.trim())
                    .filter(Boolean);

                  return (
                    <article
                      key={order.id}
                      className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md"
                    >
                      <header className="flex flex-wrap items-center justify-between gap-gutter-sm">
                        <div className="flex flex-wrap items-center gap-gutter-sm">
                          <span className="font-mono text-mono-md text-accent tabular-nums">
                            {order.id}
                          </span>
                          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                            {order.createdAt}
                          </span>
                          <span className="rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-0.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                            {order.deliveryMode === 'entrega' ? 'Entrega' : 'Retirada'}
                          </span>
                        </div>
                        <span
                          className={`rounded-full px-gutter-sm py-0.5 font-label text-label-sm shrink-0 ${statusClass}`}
                        >
                          {statusText}
                        </span>
                      </header>

                      {/* Quem fez o pedido e celular para contato */}
                      {(() => {
                        const telHref = buildTelHref(order.customerPhone);
                        const whatsAppHref = buildWhatsAppHref(
                          order.customerPhone,
                          order.customerName,
                          order.id,
                        );
                        const isCopied = copiedPhoneOrderId === order.id;

                        return (
                          <div className="rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high px-3 py-2.5 flex flex-col gap-2">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="material-symbols-outlined text-[18px] text-accent shrink-0"
                                  aria-hidden="true"
                                >
                                  person
                                </span>
                                <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                                  {order.customerName}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-light-on-surface dark:text-dark-on-surface">
                                <span
                                  className="material-symbols-outlined text-[16px] text-accent shrink-0"
                                  aria-hidden="true"
                                >
                                  smartphone
                                </span>
                                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                  Celular:
                                </span>
                                <span className="font-mono text-body-sm font-medium tabular-nums">
                                  {order.customerPhone}
                                </span>
                              </div>
                            </div>

                            {(whatsAppHref || telHref) && (
                              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                                {whatsAppHref && (
                                  <a
                                    href={whatsAppHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-full bg-success text-on-success px-3 py-1 font-label text-label-sm hover:opacity-90 transition-opacity"
                                  >
                                    <span
                                      className="material-symbols-outlined text-[15px]"
                                      aria-hidden="true"
                                    >
                                      chat
                                    </span>
                                    <span>WhatsApp</span>
                                  </a>
                                )}
                                {telHref && (
                                  <a
                                    href={telHref}
                                    className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest transition-colors"
                                  >
                                    <span
                                      className="material-symbols-outlined text-[15px]"
                                      aria-hidden="true"
                                    >
                                      call
                                    </span>
                                    <span>Ligar</span>
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyCustomerPhone(order.id, order.customerPhone)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer transition-colors"
                                >
                                  <span
                                    className="material-symbols-outlined text-[15px]"
                                    aria-hidden="true"
                                  >
                                    {isCopied ? 'check' : 'content_copy'}
                                  </span>
                                  <span>{isCopied ? 'Copiado!' : 'Copiar número'}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Itens do pedido bem descritos */}
                      <div className="flex flex-col gap-1">
                        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
                          Itens do pedido
                        </span>
                        <ul className="flex flex-col gap-1">
                          {itemLines.map((line, idx) => (
                            <li
                              key={`${order.id}-item-${idx}`}
                              className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface flex items-start gap-1.5"
                            >
                              <span className="text-accent font-bold">•</span>
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                        {order.orderNotes && (
                          <p className="mt-1 rounded-sm bg-light-surface-container-highest dark:bg-dark-surface-container-highest px-2.5 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                            <strong>Observações:</strong> {order.orderNotes}
                          </p>
                        )}
                      </div>

                      {/* Onde será a entrega / Retirada completa */}
                      <div className="rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2.5 flex items-start gap-2">
                        <span
                          className="material-symbols-outlined text-[18px] text-accent shrink-0 mt-0.5"
                          aria-hidden="true"
                        >
                          {order.deliveryMode === 'entrega' ? 'location_on' : 'storefront'}
                        </span>
                        <div className="flex flex-col gap-0.5 text-body-sm">
                          {order.deliveryMode === 'entrega' ? (
                            <>
                              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
                                Endereço completo de entrega
                              </span>
                              <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                                {order.deliveryAddress || order.addressOrNote}
                              </p>
                              {order.deliveryNeighborhood && (
                                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                  <strong>Bairro:</strong> {order.deliveryNeighborhood}
                                </p>
                              )}
                              {order.deliveryReference && (
                                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                  <strong>Complemento / Referência:</strong> {order.deliveryReference}
                                </p>
                              )}
                            </>
                          ) : (
                            <>
                              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
                                Retirada no balcão
                              </span>
                              <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                                {order.deliveryReference || order.addressOrNote}
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      <footer className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant dark:border-dark-outline-variant">
                        <div className="flex flex-col">
                          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            Pagamento: <strong className="text-light-on-surface dark:text-dark-on-surface">{order.paymentMethod}</strong>
                            {order.paymentMethod === 'Dinheiro' && order.changeFor
                              ? ` • Troco p/: ${order.changeFor}`
                              : ''}
                          </span>
                          <span className="font-headline text-title-lg text-accent tabular-nums">
                            {formatBRL(order.total)}
                          </span>
                        </div>
                        {isDone ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant px-gutter-md py-gutter-xs font-label text-label-sm">
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                              inventory_2
                            </span>
                            <span>Arquivado</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void onAdvanceOrder(order.id)}
                            className="rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-gutter-xs font-label text-label-lg cursor-pointer hover:opacity-90 transition-opacity"
                          >
                            {actionLabel}
                          </button>
                        )}
                      </footer>
                    </article>
                  );
                })
              )}
            </div>
          )}

          {/* Panel: Cardápio (Somente Administrador) */}
          {isAdmin && activeTab === 'menu' && (
            <div
              role="tabpanel"
              id="panel-menu"
              aria-labelledby="tab-menu-mgmt"
              className={`flex flex-col gap-gutter-sm transition-opacity ${
                license.isLocked ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
              {MENU_ITEMS.map((item) => {
                const isPaused = pausedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md"
                  >
                    <div className="min-w-0">
                      <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                        {item.name}
                      </p>
                      <p className="font-body text-body-sm text-accent tabular-nums">
                        {formatBRL(item.price)} • {categoryLabelMap[item.category]}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onToggleItemAvailability(item.id)}
                      className={`rounded-full px-gutter-md py-gutter-xs font-label text-label-sm shrink-0 cursor-pointer transition-colors ${
                        isPaused
                          ? 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          : 'bg-success text-on-success'
                      }`}
                    >
                      {isPaused ? 'Pausado' : 'Disponível'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Panel: Área de Acesso (Somente Administrador) */}
          {isAdmin && activeTab === 'team' && (
            <div
              role="tabpanel"
              id="panel-team"
              aria-labelledby="tab-team-mgmt"
              className="flex flex-col gap-gutter-md"
            >
              <article className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-md">
                <div>
                  <h3 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                    Área Exclusiva • Administrador {ADMIN_NAME}
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    O Painel do Vendedor entra somente com a senha de liberação mensal configurada em Licença Mensal. Aqui você gerencia a senha do Administrador {ADMIN_NAME} e contas Supabase.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant">
                  <button
                    type="button"
                    onClick={() => {
                      setStaffCreateMode('vendedor');
                      setStaffFeedback(null);
                    }}
                    className={`rounded-full py-1.5 font-label text-label-sm cursor-pointer transition-colors ${
                      staffCreateMode === 'vendedor'
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    Acesso & Senha Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStaffCreateMode('administrador');
                      setStaffFeedback(null);
                    }}
                    className={`rounded-full py-1.5 font-label text-label-sm cursor-pointer transition-colors ${
                      staffCreateMode === 'administrador'
                        ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    Equipe (Supabase)
                  </button>
                </div>

                {staffCreateMode === 'vendedor' ? (
                  <div className="flex flex-col gap-gutter-sm">
                    <div className="rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant p-3 flex flex-col gap-1">
                      <span className="font-label text-label-sm text-accent">
                        Entrada do Painel do Vendedor
                      </span>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Para entrar no Painel do Vendedor, é exigida somente a{' '}
                        <strong className="text-light-on-surface dark:text-dark-on-surface">
                          Senha de Liberação Mensal
                        </strong>{' '}
                        salva abaixo no Supabase (ou definida no cartão <strong>Licença Mensal</strong>).
                      </p>
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="staff-vendor-only-password"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Nova senha da Vendedora (mínimo 4 caracteres)
                      </label>
                      <div className="flex items-center gap-gutter-sm">
                        <div className="relative flex-1 min-w-0">
                          <input
                            id="staff-vendor-only-password"
                            type={showVendorQuickPass ? 'text' : 'password'}
                            maxLength={40}
                            value={vendorQuickPass}
                            onChange={(e) => {
                              setVendorQuickPass(e.target.value);
                              if (staffFeedback) setStaffFeedback(null);
                            }}
                            placeholder="Digite a nova senha da Vendedora"
                            className="w-full rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant pl-3 pr-10 py-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary-container dark:focus:border-dark-primary-container"
                          />
                          <button
                            type="button"
                            onClick={() => setShowVendorQuickPass((v) => !v)}
                            aria-label={showVendorQuickPass ? 'Ocultar senha' : 'Mostrar senha'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                              {showVendorQuickPass ? 'visibility_off' : 'visibility'}
                            </span>
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={savingStaff}
                          onClick={() => void handleUpdateVendorQuickPasswordClick()}
                          className="shrink-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-gutter-sm font-label text-label-lg cursor-pointer disabled:opacity-50"
                        >
                          {savingStaff ? 'Salvando...' : 'Salvar Vendedora'}
                        </button>
                      </div>
                      {licenseKeyInDb && onClearLicenseKeyOverride && (
                        <button
                          type="button"
                          onClick={() => void handleClearLicenseOverrideClick()}
                          className="text-left font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant underline cursor-pointer mt-1"
                        >
                          Usar senha dos Secrets do AI Studio (remover senha salva aqui)
                        </button>
                      )}
                    </div>

                    <div className="pt-gutter-sm border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="staff-admin-only-password"
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Senha de acesso do Administrador {ADMIN_NAME} (mínimo 4 caracteres)
                      </label>
                      <div className="flex items-center gap-gutter-sm">
                        <div className="relative flex-1 min-w-0">
                          <input
                            id="staff-admin-only-password"
                            type={showAdminOnlyNewPass ? 'text' : 'password'}
                            maxLength={72}
                            value={adminOnlyNewPass}
                            onChange={(e) => setAdminOnlyNewPass(e.target.value)}
                            placeholder={`Alterar senha do Administrador ${ADMIN_NAME}`}
                            className="w-full rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant pl-3 pr-10 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary-container dark:focus:border-dark-primary-container"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAdminOnlyNewPass((v) => !v)}
                            aria-label={showAdminOnlyNewPass ? 'Ocultar senha' : 'Mostrar senha'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                              {showAdminOnlyNewPass ? 'visibility_off' : 'visibility'}
                            </span>
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={savingStaff}
                          onClick={() => void handleUpdateAdminPasswordClick()}
                          className="shrink-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-gutter-sm font-label text-label-lg cursor-pointer disabled:opacity-50"
                        >
                          {savingStaff ? 'Salvando...' : 'Salvar Admin'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-gutter-sm">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                      <div className="flex flex-col gap-gutter-xs">
                        <label
                          htmlFor="staff-admin-name"
                          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Nome
                        </label>
                        <input
                          id="staff-admin-name"
                          type="text"
                          maxLength={80}
                          value={staffNameInput}
                          onChange={(e) => setStaffNameInput(e.target.value)}
                          placeholder="Ex: Raquel ou Anderson"
                          className="w-full rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary-container dark:focus:border-dark-primary-container"
                        />
                      </div>
                      <div className="flex flex-col gap-gutter-xs">
                        <label
                          htmlFor="staff-google-role"
                          className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Perfil
                        </label>
                        <select
                          id="staff-google-role"
                          value={googleRoleSelect}
                          onChange={(e) =>
                            setGoogleRoleSelect(e.target.value as 'vendedor' | 'administrador')
                          }
                          className="w-full rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary-container dark:focus:border-dark-primary-container"
                        >
                          <option value="vendedor">Vendedor (E-mail)</option>
                          <option value="administrador">Administrador (E-mail)</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex items-center gap-gutter-sm">
                      <input
                        type="email"
                        maxLength={160}
                        value={staffEmailInput}
                        onChange={(e) => setStaffEmailInput(e.target.value)}
                        placeholder="E-mail autorizado"
                        aria-label="E-mail autorizado"
                        className="flex-1 min-w-0 rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary-container dark:focus:border-dark-primary-container"
                      />
                      <button
                        type="button"
                        disabled={savingStaff}
                        onClick={() => void handleCreateGoogleStaff()}
                        className="shrink-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container px-gutter-lg py-gutter-sm font-label text-label-lg cursor-pointer disabled:opacity-50"
                      >
                        {savingStaff ? 'Salvando...' : 'Autorizar'}
                      </button>
                    </div>
                  </div>
                )}

                {staffFeedback && (
                  <p
                    className={`font-body text-body-sm ${
                      staffFeedback.type === 'success'
                        ? 'text-success'
                        : 'text-light-error dark:text-dark-error'
                    }`}
                  >
                    {staffFeedback.text}
                  </p>
                )}
              </article>

              <div className="flex flex-col gap-gutter-sm">
                {/* Primary Root Administrator */}
                <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md">
                  <div className="min-w-0">
                    <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                      Administrador Principal: {ADMIN_NAME}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {ADMIN_EMAIL}
                    </p>
                  </div>
                  <span className="font-label text-label-sm text-accent shrink-0">
                    {ADMIN_NAME} • Admin
                  </span>
                </div>

                {staffRoles
                  .filter((entry) => entry.email !== ADMIN_EMAIL)
                  .map((entry) => (
                    <div
                      key={entry.email}
                      className="rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md"
                    >
                      <div className="min-w-0">
                        <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                          {entry.name}
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {entry.email} · {entry.role === 'vendedor' ? 'Vendedor (E-mail)' : 'Administrador (E-mail)'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onRemoveStaffRole(entry.email)}
                        aria-label={`Remover acesso de ${entry.email}`}
                        className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-error dark:text-dark-error px-gutter-md py-1 font-label text-label-sm shrink-0 cursor-pointer"
                      >
                        Remover
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
