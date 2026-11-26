import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { MenuView } from './components/MenuView';
import { VendorView } from './components/VendorView';
import {
  DEFAULT_VENDOR_CREDENTIALS,
  INITIAL_CART,
  INITIAL_LICENSE,
  INITIAL_ORDERS,
  INITIAL_PAUSED_IDS,
  MENU_ITEMS,
  formatBRL,
  formatDateTimeBR,
  generateRandomSaltHex,
  hashVendorPassword,
  isValidDateTimeBR,
  isValidVendorLogin,
  parseDateTimeBR,
  type DeliveryMode,
  type LicenseState,
  type Order,
  type PaymentMethod,
  type StaffRoleEntry,
  type VendorLoginEntry,
} from './data/menuData';
import {
  ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  type UserRole,
} from './firebase';

type ActiveScreen = 'menu' | 'vendor' | 'split';

const CART_STORAGE_KEY = 'raquel_hamburgueria_cart_v2';
const LEGACY_CART_STORAGE_KEY = 'raquel_hamburgueria_cart_v1';
const SOUND_STORAGE_KEY = 'raquel_hamburgueria_sound_v1';

function loadInitialCart(): Record<string, number> {
  try {
    localStorage.removeItem(LEGACY_CART_STORAGE_KEY);
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, number>;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read issues
  }
  return INITIAL_CART;
}

function loadInitialSound(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === '0') return false;
  } catch {
    // Ignore storage read issues
  }
  return true;
}

function playNewOrderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.3);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 800);
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

export default function App() {
  const [screen, setScreen] = useState<ActiveScreen>('menu');
  const [isDark, setIsDark] = useState(true);
  const [cart, setCart] = useState<Record<string, number>>(loadInitialCart);

  // Auth & RBAC state
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [firebaseRole, setFirebaseRole] = useState<UserRole>('cliente');
  const [vendorLoginSession, setVendorLoginSession] = useState<{
    login: string;
    name: string;
  } | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  // Public store state (synced from Firestore store/public)
  const [storeOpen, setStoreOpen] = useState(true);
  const [pausedIds, setPausedIds] = useState<string[]>(INITIAL_PAUSED_IDS);
  const [isLocked, setIsLocked] = useState(INITIAL_LICENSE.isLocked);
  const [expiryDate, setExpiryDate] = useState(INITIAL_LICENSE.expiryDate);

  // Restricted staff state (synced only for Vendedor & Administrador)
  const [currentKey, setCurrentKey] = useState(INITIAL_LICENSE.currentKey);
  const [ordersTodayBase, setOrdersTodayBase] = useState(16);
  const [revenueTodayBase, setRevenueTodayBase] = useState(528);
  const [orders, setOrders] = useState<Order[]>([]);
  const [staffRoles, setStaffRoles] = useState<StaffRoleEntry[]>([]);
  const [vendorLogins, setVendorLogins] = useState<VendorLoginEntry[]>([]);

  const [vendorTabRequest, setVendorTabRequest] = useState<'orders' | 'menu' | 'team'>('orders');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(loadInitialSound);
  const [latestIncomingOrder, setLatestIncomingOrder] = useState<Order | null>(null);

  const soundEnabledRef = useRef(soundEnabled);
  const hasLoadedInitialOrdersRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const defaultVendorSeedAttemptedRef = useRef(false);

  const userRole: UserRole = vendorLoginSession ? 'vendedor' : firebaseRole;
  const isStaff = userRole === 'vendedor' || userRole === 'administrador';

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage write issues
    }
  }, [cart]);

  // Ensure non-staff users can never stay on vendor or split screens
  useEffect(() => {
    if (!isStaff && screen !== 'menu') {
      setScreen('menu');
    }
  }, [isStaff, screen]);

  // Ensure non-admins can never stay on the admin-only access tab
  useEffect(() => {
    if (userRole !== 'administrador' && vendorTabRequest === 'team') {
      setVendorTabRequest('orders');
    }
  }, [userRole, vendorTabRequest]);

  // Listen to Firebase Auth state and resolve role
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthError('');
      if (!user || !user.email) {
        setUserEmail(null);
        setFirebaseRole('cliente');
        setVendorLoginSession(null);
        setAuthLoading(false);
        return;
      }

      const emailLower = user.email.toLowerCase();
      setUserEmail(emailLower);

      if (emailLower === ADMIN_EMAIL && user.emailVerified) {
        setFirebaseRole('administrador');
        setAuthLoading(false);
        return;
      }

      const rolePath = `staff_roles/${emailLower}`;
      try {
        const snap = await getDoc(doc(db, 'staff_roles', emailLower));
        if (snap.exists()) {
          const data = snap.data() as { role?: string };
          if (data.role === 'administrador' && user.emailVerified) {
            setFirebaseRole('administrador');
          } else if (data.role === 'vendedor' && user.emailVerified) {
            setFirebaseRole('vendedor');
          } else {
            setFirebaseRole('cliente');
          }
        } else {
          setFirebaseRole('cliente');
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, rolePath);
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // Subscribe to public store state (store/public)
  useEffect(() => {
    const publicRef = doc(db, 'store', 'public');
    const unsubscribe = onSnapshot(
      publicRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as {
            storeOpen?: boolean;
            isLocked?: boolean;
            expiryDate?: string;
            pausedIds?: string[];
          };
          if (typeof data.storeOpen === 'boolean') setStoreOpen(data.storeOpen);
          if (typeof data.isLocked === 'boolean') setIsLocked(data.isLocked);
          if (typeof data.expiryDate === 'string') {
            const legacy =
              data.expiryDate === '26/12/2026' ||
              data.expiryDate === '26/01/2027' ||
              data.expiryDate === '10/12/2026';
            setExpiryDate(legacy ? INITIAL_LICENSE.expiryDate : data.expiryDate);
          }
          if (Array.isArray(data.pausedIds)) setPausedIds(data.pausedIds);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'store/public');
      },
    );
    return () => unsubscribe();
  }, []);

  // Initialize seed documents & subscribe to private store + orders ONLY for Vendedor / Administrador
  useEffect(() => {
    if (!isStaff) {
      setOrders([]);
      setLatestIncomingOrder(null);
      hasLoadedInitialOrdersRef.current = false;
      seenOrderIdsRef.current.clear();
      return;
    }

    let cancelled = false;

    const ensureInitialStoreData = async () => {
      try {
        const publicSnap = await getDoc(doc(db, 'store', 'public'));
        if (!publicSnap.exists() && !cancelled) {
          await setDoc(doc(db, 'store', 'public'), {
            storeOpen: true,
            isLocked: false,
            expiryDate: INITIAL_LICENSE.expiryDate,
            pausedIds: INITIAL_PAUSED_IDS,
            updatedAt: serverTimestamp(),
          });
        } else if (
          publicSnap.exists() &&
          !cancelled &&
          ((publicSnap.data() as { expiryDate?: string }).expiryDate === '26/12/2026' ||
            (publicSnap.data() as { expiryDate?: string }).expiryDate === '26/01/2027' ||
            (publicSnap.data() as { expiryDate?: string }).expiryDate === '10/12/2026')
        ) {
          await updateDoc(doc(db, 'store', 'public'), {
            expiryDate: INITIAL_LICENSE.expiryDate,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'store/public');
      }

      try {
        const privateSnap = await getDoc(doc(db, 'store', 'private'));
        if (!privateSnap.exists() && !cancelled) {
          await setDoc(doc(db, 'store', 'private'), {
            currentKey: INITIAL_LICENSE.currentKey,
            ordersTodayBase: 16,
            revenueTodayBase: 528,
            updatedAt: serverTimestamp(),
          });

          // Seed initial orders matching the design
          for (const seed of INITIAL_ORDERS) {
            const docId = seed.id.replace('#', '');
            await setDoc(doc(db, 'orders', docId), {
              orderCode: seed.id,
              customerName: seed.customerName,
              customerPhone: seed.customerPhone,
              deliveryMode: seed.deliveryMode,
              deliveryAddress: seed.deliveryAddress,
              deliveryNeighborhood: seed.deliveryNeighborhood,
              deliveryReference: seed.deliveryReference,
              paymentMethod: seed.paymentMethod,
              changeFor: seed.changeFor,
              orderNotes: seed.orderNotes,
              status: seed.status,
              itemsSummary: seed.itemsSummary,
              addressOrNote: seed.addressOrNote,
              total: seed.total,
              createdAtLabel: seed.createdAt,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'store/private');
      }
    };

    void ensureInitialStoreData();

    const unsubPrivate = onSnapshot(
      doc(db, 'store', 'private'),
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as {
            currentKey?: string;
            ordersTodayBase?: number;
            revenueTodayBase?: number;
          };
          if (typeof data.currentKey === 'string') {
            setCurrentKey(
              data.currentKey === 'RAQUEL-1126' ? 'RAQUEL-3030' : data.currentKey,
            );
          }
          if (typeof data.ordersTodayBase === 'number') {
            setOrdersTodayBase(data.ordersTodayBase);
          }
          if (typeof data.revenueTodayBase === 'number') {
            setRevenueTodayBase(data.revenueTodayBase);
          }
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'store/private');
      },
    );

    const ordersQuery = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
    const unsubOrders = onSnapshot(
      ordersQuery,
      (snapshot) => {
        const list: Order[] = snapshot.docs.map((d) => {
          const data = d.data() as {
            orderCode: string;
            customerName?: string;
            customerPhone?: string;
            deliveryMode: DeliveryMode;
            deliveryAddress?: string;
            deliveryNeighborhood?: string;
            deliveryReference?: string;
            paymentMethod: PaymentMethod;
            changeFor?: string;
            orderNotes?: string;
            status: Order['status'];
            itemsSummary: string;
            addressOrNote: string;
            total: number;
            createdAtLabel: string;
          };
          return {
            id: data.orderCode || `#${d.id}`,
            customerName: data.customerName || 'Cliente (pedido anterior)',
            customerPhone: data.customerPhone || 'Não informado',
            deliveryMode: data.deliveryMode,
            deliveryAddress: data.deliveryAddress || data.addressOrNote || '',
            deliveryNeighborhood: data.deliveryNeighborhood || '',
            deliveryReference: data.deliveryReference || '',
            paymentMethod: data.paymentMethod,
            changeFor: data.changeFor || '',
            orderNotes: data.orderNotes || '',
            status: data.status,
            itemsSummary: data.itemsSummary,
            addressOrNote: data.addressOrNote,
            total: data.total,
            createdAt: data.createdAtLabel || 'Agora',
          };
        });
        setOrders(list);

        if (!hasLoadedInitialOrdersRef.current) {
          for (const docItem of snapshot.docs) {
            seenOrderIdsRef.current.add(docItem.id);
          }
          hasLoadedInitialOrdersRef.current = true;
        } else {
          const newChanges = snapshot
            .docChanges()
            .filter(
              (change) =>
                change.type === 'added' && !seenOrderIdsRef.current.has(change.doc.id),
            );

          for (const docItem of snapshot.docs) {
            seenOrderIdsRef.current.add(docItem.id);
          }

          if (newChanges.length > 0) {
            const newestDoc = newChanges[0].doc;
            const newestData = newestDoc.data() as { orderCode?: string };
            const targetCode = newestData.orderCode || `#${newestDoc.id}`;
            const matchedOrder = list.find((o) => o.id === targetCode);

            if (matchedOrder && matchedOrder.status === 'Novo') {
              setLatestIncomingOrder(matchedOrder);
              if (soundEnabledRef.current) {
                playNewOrderChime();
              }
              if (
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                try {
                  new Notification(`Novo pedido ${matchedOrder.id} • Raquel Hamburgueria`, {
                    body: `${matchedOrder.customerName} (${matchedOrder.customerPhone}) — ${matchedOrder.itemsSummary}`,
                  });
                } catch {
                  // Ignore notification restriction in embedded frames
                }
              }
            }
          }
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'orders');
      },
    );

    return () => {
      cancelled = true;
      hasLoadedInitialOrdersRef.current = false;
      seenOrderIdsRef.current.clear();
      unsubPrivate();
      unsubOrders();
    };
  }, [isStaff]);

  // Subscribe to staff_roles and vendor_logins ONLY when signed in as Administrador
  useEffect(() => {
    if (firebaseRole !== 'administrador' || vendorLoginSession !== null) {
      setStaffRoles([]);
      setVendorLogins([]);
      if (firebaseRole !== 'administrador') {
        defaultVendorSeedAttemptedRef.current = false;
      }
      return;
    }

    const unsubRoles = onSnapshot(
      collection(db, 'staff_roles'),
      (snapshot) => {
        const list: StaffRoleEntry[] = snapshot.docs.map((d) => {
          const data = d.data() as StaffRoleEntry;
          return {
            email: data.email,
            login: data.login || data.email.split('@')[0],
            name: data.name,
            role: data.role,
          };
        });
        setStaffRoles(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'staff_roles');
      },
    );

    const unsubVendorLogins = onSnapshot(
      collection(db, 'vendor_logins'),
      (snapshot) => {
        const list: VendorLoginEntry[] = snapshot.docs.map((d) => {
          const data = d.data() as VendorLoginEntry;
          return {
            login: data.login || d.id,
            name: data.name,
            salt: data.salt,
            passwordHash: data.passwordHash,
            active: data.active,
          };
        });
        setVendorLogins(list);

        let alreadySeeded = false;
        try {
          alreadySeeded = localStorage.getItem('raquel_default_vendor_login_seeded_v1') === '1';
        } catch {
          alreadySeeded = false;
        }

        if (list.length === 0 && !alreadySeeded && !defaultVendorSeedAttemptedRef.current) {
          defaultVendorSeedAttemptedRef.current = true;
          void (async () => {
            try {
              const salt = generateRandomSaltHex();
              const passwordHash = await hashVendorPassword(salt, DEFAULT_VENDOR_CREDENTIALS.password);
              await setDoc(doc(db, 'vendor_logins', DEFAULT_VENDOR_CREDENTIALS.login), {
                login: DEFAULT_VENDOR_CREDENTIALS.login,
                name: DEFAULT_VENDOR_CREDENTIALS.name,
                salt,
                passwordHash,
                active: true,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              try {
                localStorage.setItem('raquel_default_vendor_login_seeded_v1', '1');
              } catch {
                // Ignore storage write errors
              }
            } catch (error) {
              handleFirestoreError(
                error,
                OperationType.WRITE,
                `vendor_logins/${DEFAULT_VENDOR_CREDENTIALS.login}`,
              );
            }
          })();
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'vendor_logins');
      },
    );

    return () => {
      unsubRoles();
      unsubVendorLogins();
    };
  }, [firebaseRole, vendorLoginSession]);

  const isExpiredByTime = useMemo(() => {
    const parsed = parseDateTimeBR(expiryDate);
    return parsed ? Date.now() > parsed.getTime() : false;
  }, [expiryDate]);

  const license: LicenseState = useMemo(
    () => ({
      isLocked: isLocked || isExpiredByTime,
      expiryDate,
      currentKey,
    }),
    [isLocked, isExpiredByTime, expiryDate, currentKey],
  );

  const ordersToday = ordersTodayBase + orders.length;
  const revenueToday = useMemo(
    () => revenueTodayBase + orders.reduce((acc, o) => acc + o.total, 0),
    [revenueTodayBase, orders],
  );

  const handleSignInAdmin = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      setVendorLoginSession(null);
      await signInWithPopup(auth, googleProvider);
    } catch {
      setAuthError('Não foi possível concluir o login do administrador com o Google.');
      setAuthLoading(false);
    }
  };

  const handleSignInVendor = async (login: string, password: string): Promise<boolean> => {
    setAuthError('');
    const cleanLogin = login.trim().toLowerCase();
    if (!isValidVendorLogin(cleanLogin) || password.length < 3) {
      setAuthError('Informe o login válido e a senha fornecida pelo administrador.');
      return false;
    }

    setAuthLoading(true);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
        const result = await signInWithPopup(auth, googleProvider);
        currentUser = result.user;
      }

      const emailLower = (currentUser.email || '').toLowerCase();
      let isAuthorizedStaff = emailLower === ADMIN_EMAIL && currentUser.emailVerified;
      if (!isAuthorizedStaff && emailLower) {
        const roleSnap = await getDoc(doc(db, 'staff_roles', emailLower));
        if (roleSnap.exists()) {
          const r = (roleSnap.data() as { role?: string }).role;
          isAuthorizedStaff = (r === 'administrador' || r === 'vendedor') && currentUser.emailVerified;
        }
      }

      if (!isAuthorizedStaff) {
        setAuthError(
          'Esta conta Google ainda não foi liberada pelo Administrador na aba Acessos.',
        );
        setAuthLoading(false);
        return false;
      }

      let loginSnap = await getDoc(doc(db, 'vendor_logins', cleanLogin));
      if (!loginSnap.exists() && cleanLogin === DEFAULT_VENDOR_CREDENTIALS.login && emailLower === ADMIN_EMAIL) {
        const salt = generateRandomSaltHex();
        const passwordHash = await hashVendorPassword(salt, DEFAULT_VENDOR_CREDENTIALS.password);
        await setDoc(doc(db, 'vendor_logins', DEFAULT_VENDOR_CREDENTIALS.login), {
          login: DEFAULT_VENDOR_CREDENTIALS.login,
          name: DEFAULT_VENDOR_CREDENTIALS.name,
          salt,
          passwordHash,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        loginSnap = await getDoc(doc(db, 'vendor_logins', cleanLogin));
      }

      if (!loginSnap.exists()) {
        setAuthError('Login ou senha incorretos. Solicite os dados ao administrador.');
        setAuthLoading(false);
        return false;
      }

      const vendorData = loginSnap.data() as VendorLoginEntry;
      const candidateHash = await hashVendorPassword(vendorData.salt, password);
      if (!vendorData.active || candidateHash !== vendorData.passwordHash) {
        setAuthError('Login ou senha incorretos. Solicite os dados ao administrador.');
        setAuthLoading(false);
        return false;
      }

      setVendorLoginSession({ login: vendorData.login, name: vendorData.name });
      setVendorTabRequest('orders');
      setScreen('vendor');
      setAuthLoading(false);
      return true;
    } catch {
      setAuthError('Não foi possível validar o acesso do vendedor. Tente novamente.');
      setAuthLoading(false);
      return false;
    }
  };

  const handleSignOut = async () => {
    setVendorLoginSession(null);
    await signOut(auth);
    setVendorTabRequest('orders');
    setScreen('menu');
  };

  const handleUpdateQty = (id: string, delta: number) => {
    setCart((prev) => {
      if (delta > 0 && pausedIds.includes(id)) return prev;
      const nextCart = { ...prev };
      const nextQty = (nextCart[id] || 0) + delta;
      if (nextQty <= 0) {
        delete nextCart[id];
      } else {
        nextCart[id] = nextQty;
      }
      return nextCart;
    });
  };

  const handleToggleStore = async () => {
    if (!isStaff) return;
    try {
      await updateDoc(doc(db, 'store', 'public'), {
        storeOpen: !storeOpen,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'store/public');
    }
  };

  const handleToggleLockSim = async () => {
    if (!isStaff) return;
    try {
      await updateDoc(doc(db, 'store', 'public'), {
        isLocked: !isLocked,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'store/public');
    }
  };

  const handleSaveAdminLicense = async (newKey: string, newExpiry: string) => {
    if (userRole !== 'administrador') return;
    const sanitizedKey = newKey.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
    const trimmedExpiry = newExpiry.trim();
    if (sanitizedKey.length < 4 || !isValidDateTimeBR(trimmedExpiry)) {
      return;
    }

    try {
      await updateDoc(doc(db, 'store', 'public'), {
        isLocked: false,
        expiryDate: trimmedExpiry,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'store/public');
    }

    try {
      await updateDoc(doc(db, 'store', 'private'), {
        currentKey: sanitizedKey,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'store/private');
    }
  };

  const handleUnlockWithKey = async (enteredKey: string): Promise<boolean> => {
    if (!isStaff) return false;
    const normalized = enteredKey.trim().toUpperCase();
    if (!normalized || normalized !== currentKey) {
      return false;
    }
    try {
      await updateDoc(doc(db, 'store', 'public'), {
        isLocked: false,
        updatedAt: serverTimestamp(),
      });
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'store/public');
    }
  };

  const handlePlaceOrder = async ({
    customerName,
    customerPhone,
    deliveryMode,
    deliveryAddress,
    deliveryNeighborhood,
    deliveryReference,
    paymentMethod,
    changeFor,
    orderNotes,
  }: {
    customerName: string;
    customerPhone: string;
    deliveryMode: DeliveryMode;
    deliveryAddress: string;
    deliveryNeighborhood: string;
    deliveryReference: string;
    paymentMethod: PaymentMethod;
    changeFor: string;
    orderNotes: string;
  }): Promise<string> => {
    const suffix = String(Date.now()).slice(-4);
    const orderCode = `#RQ-${suffix}`;
    const docId = `RQ-${suffix}-${Math.random().toString(36).slice(2, 6)}`;

    let total = 0;
    const parts: string[] = [];
    for (const [id, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const item = MENU_ITEMS.find((m) => m.id === id);
      if (item) {
        const subtotal = item.price * qty;
        total += subtotal;
        parts.push(`${qty}x ${item.name} (${formatBRL(subtotal)})`);
      }
    }

    const cleanName = customerName.trim().slice(0, 80);
    const cleanPhone = customerPhone.trim().slice(0, 25);
    const cleanAddress =
      deliveryMode === 'entrega'
        ? deliveryAddress.trim().slice(0, 200)
        : 'Retirada no balcão';
    const cleanNeighborhood =
      deliveryMode === 'entrega' ? deliveryNeighborhood.trim().slice(0, 100) : '';
    const cleanReference = deliveryReference.trim().slice(0, 180);
    const cleanChangeFor =
      paymentMethod === 'Dinheiro' ? changeFor.trim().slice(0, 40) : '';
    const cleanNotes = orderNotes.trim().slice(0, 250);

    const itemsSummary = parts.join(' • ').slice(0, 500);
    const addressOrNote =
      deliveryMode === 'entrega'
        ? `${cleanAddress}${cleanNeighborhood ? ` — ${cleanNeighborhood}` : ''}${
            cleanReference ? ` (Ref: ${cleanReference})` : ''
          }`.slice(0, 300)
        : `Retirada no balcão${cleanReference ? ` — ${cleanReference}` : ''}`.slice(0, 300);

    try {
      await setDoc(doc(db, 'orders', docId), {
        orderCode,
        customerName: cleanName,
        customerPhone: cleanPhone,
        deliveryMode,
        deliveryAddress: cleanAddress,
        deliveryNeighborhood: cleanNeighborhood,
        deliveryReference: cleanReference,
        paymentMethod,
        changeFor: cleanChangeFor,
        orderNotes: cleanNotes,
        status: 'Novo',
        itemsSummary,
        addressOrNote,
        total,
        createdAtLabel: formatDateTimeBR(new Date()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCart({});
      return orderCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `orders/${docId}`);
    }
  };

  const handleAdvanceOrder = async (orderCode: string) => {
    if (!isStaff) return;
    const target = orders.find((o) => o.id === orderCode);
    if (!target || target.status === 'Pronto') return;

    const nextStatus = target.status === 'Novo' ? 'Em preparo' : 'Pronto';
    // Locate underlying Firestore doc by querying orders snapshot or matching doc id
    try {
      const ordersQuery = query(collection(db, 'orders'));
      // We can match orderCode cleanly via collection snapshot or store docId; let's match via doc lookup:
      // Actually let's check both docId formats or keep docId in Order! Wait: let's look up via getDocs if needed, OR even cleaner: store docId on Order? Let's keep Order.id as orderCode for UI and resolve docId cleanly:
      const { getDocs, where } = await import('firebase/firestore');
      const q = query(ordersQuery, where('orderCode', '==', orderCode));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        await updateDoc(doc(db, 'orders', d.id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${orderCode}`);
    }
  };

  const handleToggleItemAvailability = async (itemId: string) => {
    if (!isStaff) return;
    const exists = pausedIds.includes(itemId);
    const nextPaused = exists
      ? pausedIds.filter((id) => id !== itemId)
      : [...pausedIds, itemId];

    try {
      await updateDoc(doc(db, 'store', 'public'), {
        pausedIds: nextPaused,
        updatedAt: serverTimestamp(),
      });
      if (!exists) {
        setCart((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'store/public');
    }
  };

  const handleCreateVendorAccess = async ({
    name,
    login,
    password,
  }: {
    name: string;
    login: string;
    password: string;
  }): Promise<void> => {
    if (userRole !== 'administrador') return;
    const cleanLogin = login.trim().toLowerCase();
    const cleanName = name.trim().slice(0, 80);
    const salt = generateRandomSaltHex();
    const passwordHash = await hashVendorPassword(salt, password);

    const docRef = doc(db, 'vendor_logins', cleanLogin);
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        await updateDoc(docRef, {
          name: cleanName,
          salt,
          passwordHash,
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(docRef, {
          login: cleanLogin,
          name: cleanName,
          salt,
          passwordHash,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `vendor_logins/${cleanLogin}`);
    }
  };

  const handleRemoveVendorLogin = async (login: string) => {
    if (userRole !== 'administrador') return;
    const cleanLogin = login.trim().toLowerCase();
    try {
      await deleteDoc(doc(db, 'vendor_logins', cleanLogin));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `vendor_logins/${cleanLogin}`);
    }
  };

  const handleAddGoogleStaffAccess = async ({
    name,
    email,
    role,
  }: {
    name: string;
    email: string;
    role: 'vendedor' | 'administrador';
  }): Promise<void> => {
    if (userRole !== 'administrador') return;
    const emailLower = email.trim().toLowerCase();
    try {
      await setDoc(doc(db, 'staff_roles', emailLower), {
        email: emailLower,
        login: emailLower.slice(0, 160),
        name: name.trim().slice(0, 80),
        role,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `staff_roles/${emailLower}`);
    }
  };

  const handleRemoveStaffRole = async (email: string) => {
    if (userRole !== 'administrador') return;
    const emailLower = email.trim().toLowerCase();
    if (emailLower === ADMIN_EMAIL) return;
    try {
      await deleteDoc(doc(db, 'staff_roles', emailLower));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `staff_roles/${emailLower}`);
    }
  };

  const pendingOrdersCount = orders.filter((o) => o.status !== 'Pronto').length;

  useEffect(() => {
    const defaultTitle = 'Raquel Hamburgueria • Cardápio Digital';
    if (isStaff && pendingOrdersCount > 0) {
      document.title = `(${pendingOrdersCount}) Pedido no App • Raquel Hamburgueria`;
    } else {
      document.title = defaultTitle;
    }
    return () => {
      document.title = defaultTitle;
    };
  }, [isStaff, pendingOrdersCount]);

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write issues
      }
      if (next) {
        playNewOrderChime();
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface transition-colors">
      {/* Top Workspace Switcher Bar — Rendered ONLY for Vendedor and Administrador */}
      {isStaff && (
        <nav
          aria-label="Alternar visualização"
          className="w-full bg-light-surface-container-low dark:bg-dark-surface-container-lowest border-b border-light-outline-variant dark:border-dark-outline-variant px-4 py-2"
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <span className="font-display text-title-lg uppercase tracking-tight text-light-on-surface dark:text-dark-on-surface whitespace-nowrap shrink-0 hidden sm:inline">
              Raquel • {userRole === 'administrador' ? 'Administrador' : 'Vendedor'}
            </span>

            <div className="flex items-center gap-1 p-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant mx-auto sm:mx-0 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setScreen('menu')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  screen === 'menu'
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  restaurant_menu
                </span>
                <span>Cardápio Digital</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setVendorTabRequest('orders');
                  setScreen('vendor');
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  screen === 'vendor' && vendorTabRequest !== 'team'
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  storefront
                </span>
                <span>
                  Painel do Vendedor{pendingOrdersCount > 0 ? ` (${pendingOrdersCount})` : ''}
                </span>
              </button>

              {userRole === 'administrador' && (
                <button
                  type="button"
                  onClick={() => {
                    setVendorTabRequest('team');
                    setScreen('vendor');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    screen === 'vendor' && vendorTabRequest === 'team'
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    admin_panel_settings
                  </span>
                  <span>Área de Acesso</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setScreen('split')}
                className={`hidden xl:inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  screen === 'split'
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  view_column_2
                </span>
                <span>Lado a Lado</span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {isDark ? 'light_mode' : 'dark_mode'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sair do painel"
                className="inline-flex items-center gap-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  logout
                </span>
                <span className="hidden sm:inline">Sair</span>
              </button>
            </div>
          </div>
        </nav>
      )}

      {/* Live In-App Incoming Order Alert Banner — Rendered ONLY for Vendedor & Administrador */}
      {isStaff && !license.isLocked && latestIncomingOrder && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container border-b border-light-outline-variant dark:border-dark-outline-variant px-4 py-3"
        >
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[22px] shrink-0 mt-0.5" aria-hidden="true">
                notifications_active
              </span>
              <div className="min-w-0 text-body-sm">
                <p className="font-title text-title-md leading-snug">
                  Novo pedido chegou no app: {latestIncomingOrder.id} • {formatBRL(latestIncomingOrder.total)}
                </p>
                <p className="font-body opacity-95 truncate">
                  <strong>{latestIncomingOrder.customerName}</strong> ({latestIncomingOrder.customerPhone}) — {latestIncomingOrder.itemsSummary}
                </p>
                <p className="font-body opacity-90 truncate">
                  {latestIncomingOrder.deliveryMode === 'entrega' ? 'Entrega: ' : 'Retirada: '}
                  {latestIncomingOrder.addressOrNote}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={() => {
                  setVendorTabRequest('orders');
                  setScreen('vendor');
                  setLatestIncomingOrder(null);
                }}
                className="rounded-full bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-sm cursor-pointer hover:opacity-90 transition-opacity"
              >
                Ver no Painel
              </button>
              <button
                type="button"
                onClick={() => setLatestIncomingOrder(null)}
                aria-label="Fechar aviso de novo pedido"
                className="rounded-full border border-current/30 px-3 py-1.5 font-label text-label-sm cursor-pointer hover:opacity-80 transition-opacity"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Screen(s) */}
      {(!isStaff || screen === 'menu') && (
        <MenuView
          cart={cart}
          onUpdateQty={handleUpdateQty}
          pausedIds={pausedIds}
          storeOpen={storeOpen}
          license={license}
          onSaveAdminLicense={handleSaveAdminLicense}
          onUnlockWithKey={handleUnlockWithKey}
          onPlaceOrder={handlePlaceOrder}
          userRole={userRole}
          userEmail={vendorLoginSession ? vendorLoginSession.login : userEmail}
          authLoading={authLoading}
          authError={authError}
          onSignInAdmin={handleSignInAdmin}
          onSignInVendor={handleSignInVendor}
          onSignOut={handleSignOut}
          onOpenVendorPanel={(tab = 'orders') => {
            if (isStaff) {
              setVendorTabRequest(tab === 'team' && userRole === 'administrador' ? 'team' : 'orders');
              setScreen('vendor');
            }
          }}
        />
      )}

      {isStaff && screen === 'vendor' && (
        <VendorView
          userRole={userRole}
          userEmail={vendorLoginSession ? vendorLoginSession.login : userEmail}
          requestedTab={vendorTabRequest}
          onTabChange={setVendorTabRequest}
          storeOpen={storeOpen}
          onToggleStore={handleToggleStore}
          license={license}
          onToggleLockSim={handleToggleLockSim}
          onSaveAdminLicense={handleSaveAdminLicense}
          onUnlockWithKey={handleUnlockWithKey}
          ordersToday={ordersToday}
          revenueToday={revenueToday}
          orders={orders}
          onAdvanceOrder={handleAdvanceOrder}
          pausedIds={pausedIds}
          onToggleItemAvailability={handleToggleItemAvailability}
          staffRoles={staffRoles}
          vendorLogins={vendorLogins}
          onCreateVendorAccess={handleCreateVendorAccess}
          onRemoveVendorLogin={handleRemoveVendorLogin}
          onAddGoogleStaffAccess={handleAddGoogleStaffAccess}
          onRemoveStaffRole={handleRemoveStaffRole}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
        />
      )}

      {isStaff && screen === 'split' && (
        <div className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
            <MenuView
              cart={cart}
              onUpdateQty={handleUpdateQty}
              pausedIds={pausedIds}
              storeOpen={storeOpen}
              license={license}
              onSaveAdminLicense={handleSaveAdminLicense}
              onUnlockWithKey={handleUnlockWithKey}
              onPlaceOrder={handlePlaceOrder}
              userRole={userRole}
              userEmail={vendorLoginSession ? vendorLoginSession.login : userEmail}
              authLoading={authLoading}
              authError={authError}
              onSignInAdmin={handleSignInAdmin}
              onSignInVendor={handleSignInVendor}
              onSignOut={handleSignOut}
              onOpenVendorPanel={(tab = 'orders') => {
                setVendorTabRequest(tab === 'team' && userRole === 'administrador' ? 'team' : 'orders');
                setScreen('vendor');
              }}
              compactWidth
            />
          </div>
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
            <VendorView
              userRole={userRole}
              userEmail={vendorLoginSession ? vendorLoginSession.login : userEmail}
              requestedTab={vendorTabRequest}
              onTabChange={setVendorTabRequest}
              storeOpen={storeOpen}
              onToggleStore={handleToggleStore}
              license={license}
              onToggleLockSim={handleToggleLockSim}
              onSaveAdminLicense={handleSaveAdminLicense}
              onUnlockWithKey={handleUnlockWithKey}
              ordersToday={ordersToday}
              revenueToday={revenueToday}
              orders={orders}
              onAdvanceOrder={handleAdvanceOrder}
              pausedIds={pausedIds}
              onToggleItemAvailability={handleToggleItemAvailability}
              staffRoles={staffRoles}
              vendorLogins={vendorLogins}
              onCreateVendorAccess={handleCreateVendorAccess}
              onRemoveVendorLogin={handleRemoveVendorLogin}
              onAddGoogleStaffAccess={handleAddGoogleStaffAccess}
              onRemoveStaffRole={handleRemoveStaffRole}
              soundEnabled={soundEnabled}
              onToggleSound={handleToggleSound}
              compactWidth
            />
          </div>
        </div>
      )}
    </div>
  );
}
