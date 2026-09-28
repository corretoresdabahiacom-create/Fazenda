import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { 
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot,
  query,
  where,
  getDocFromServer
} from 'firebase/firestore';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'firebase/auth';

// PEGAR VARIÁVEIS DO .env (VITE)
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

console.log('🔥 Firebase Config Loaded:', {
  apiKey: firebaseConfig.apiKey?.substring(0, 10) + '...',
  projectId: firebaseConfig.projectId,
  authDomain: firebaseConfig.authDomain,
});

export const app = initializeApp(firebaseConfig);

// App Check: prova, a cada chamada ao Firebase, que o pedido vem do app de
// verdade (reCAPTCHA Enterprise / Fraud Defense — o
// reCAPTCHA v3 clássico foi descontinuado), e não de um script usando a chave pública.
// Só liga quando a chave do site existir (VITE_RECAPTCHA_SITE_KEY no
// Cloudflare). Depois de ver as métricas limpas no Console do Firebase,
// ative "Aplicar" (enforce) para Firestore e Authentication.
const CHAVE_RECAPTCHA = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
if (CHAVE_RECAPTCHA && typeof window !== 'undefined') {
  try {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(CHAVE_RECAPTCHA), isTokenAutoRefreshEnabled: true });
  } catch (e) {
    console.warn('App Check não iniciou:', e);
  }
}

// IMPORTANTE: o banco do Firestore deste projeto NÃO se chama "(default)"
// — ele foi criado originalmente pelo Google AI Studio com um nome
// customizado. Sem informar esse nome aqui, o SDK tenta conectar no banco
// "(default)", que não existe neste projeto, e TODA leitura/escrita falha
// com o erro "Database (default) not found". Isso pode ser substituído
// por uma variável de ambiente no futuro (VITE_FIREBASE_DATABASE_ID), mas
// o valor abaixo é o ID real confirmado no Firebase Console.
const FIRESTORE_DATABASE_ID =
  import.meta.env.VITE_FIREBASE_DATABASE_ID || 'ai-studio-2b3ac47a-8172-426f-a2a5-c848844ff479';

// Configuração robusta de cache offline local persistente usando IndexedDB
export const db = initializeFirestore(
  app,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  },
  FIRESTORE_DATABASE_ID,
);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log("Firebase connection successful");
  } catch (error) {
    if(error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration.");
    }
  }
}