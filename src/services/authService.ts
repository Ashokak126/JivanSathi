import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { LIMITS, UserProfile, USERNAME_REGEX } from '../types/models';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function validateUsernameFormat(username: string): string | null {
  if (username.length < LIMITS.USERNAME_MIN || username.length > LIMITS.USERNAME_MAX) {
    return `Username must be ${LIMITS.USERNAME_MIN}–${LIMITS.USERNAME_MAX} characters.`;
  }
  if (!USERNAME_REGEX.test(username)) {
    return 'Username can only contain lowercase letters, numbers, underscores, and dots.';
  }
  return null;
}

export async function isUsernameAvailable(rawUsername: string): Promise<boolean> {
  const username = normalizeUsername(rawUsername);
  if (validateUsernameFormat(username)) return false;
  const path = `usernames/${username}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', username));
    return !snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function registerWithEmail(params: {
  email: string;
  password: string;
  username: string;
  displayName: string;
}): Promise<UserProfile> {
  const username = normalizeUsername(params.username);
  const usernameErr = validateUsernameFormat(username);
  if (usernameErr) throw new Error(usernameErr);

  const displayName = params.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX);
  if (!displayName) throw new Error('Display name is required.');

  const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
  try {
    await updateProfile(cred.user, { displayName });
    const profile = await createProfileWithUniqueUsername({
      user: cred.user,
      username,
      displayName,
      avatarUrl: '',
    });
    // Send optional verification email without blocking onboarding
    sendEmailVerification(cred.user).catch(() => {});
    return profile;
  } catch (error) {
    // If username reservation failed after auth creation, clean up the orphan auth user if possible
    try {
      await cred.user.delete();
    } catch {
      // Ignore cleanup error
    }
    throw error;
  }
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function signInWithGoogle(): Promise<{ user: User; profile: UserProfile | null }> {
  const cred = await signInWithPopup(auth, googleProvider);
  const existing = await getUserProfile(cred.user.uid);
  return { user: cred.user, profile: existing };
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutUser(uid?: string): Promise<void> {
  if (uid) {
    try {
      await updateDoc(doc(db, 'users', uid), {
        isOnline: false,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Best-effort presence update before sign-out
    }
  }
  await signOut(auth);
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createProfileWithUniqueUsername(params: {
  user: User;
  username: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  isPrivate?: boolean;
}): Promise<UserProfile> {
  const username = normalizeUsername(params.username);
  const formatErr = validateUsernameFormat(username);
  if (formatErr) throw new Error(formatErr);

  const displayName = (params.displayName.trim() || username).slice(0, LIMITS.DISPLAY_NAME_MAX);
  const bio = (params.bio || '').trim().slice(0, LIMITS.BIO_MAX);
  const rawAvatar = params.avatarUrl || params.user.photoURL || '';
  const avatarUrl = rawAvatar.startsWith('data:') ? '' : rawAvatar.slice(0, 1000);
  const email = (params.user.email || '').slice(0, 254);

  const usernameRef = doc(db, 'usernames', username);
  const userRef = doc(db, 'users', params.user.uid);
  const privateRef = doc(db, 'users', params.user.uid, 'private', 'account');

  try {
    await runTransaction(db, async (tx) => {
      const unameSnap = await tx.get(usernameRef);
      if (unameSnap.exists()) {
        throw new Error('That username is already taken. Please choose another.');
      }

      const existingProfile = await tx.get(userRef);
      if (existingProfile.exists()) {
        return;
      }

      tx.set(usernameRef, {
        uid: params.user.uid,
        username,
        createdAt: serverTimestamp(),
      });

      tx.set(userRef, {
        uid: params.user.uid,
        username,
        displayName,
        bio,
        avatarUrl,
        coverUrl: '',
        isPrivate: Boolean(params.isPrivate),
        postsCount: 0,
        followersCount: 0,
        followingCount: 0,
        friendsCount: 0,
        isOnline: true,
        lastSeen: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(privateRef, {
        uid: params.user.uid,
        email,
        storyPrivacy: 'everyone',
        updatedAt: serverTimestamp(),
      });
    });

    const created = await getUserProfile(params.user.uid);
    if (!created) throw new Error('Profile creation could not be verified.');
    return created;
  } catch (error) {
    if (error instanceof Error && error.message.includes('already taken')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `users/${params.user.uid}`);
  }
}

export async function setPresence(uid: string, isOnline: boolean): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      isOnline,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-fatal background presence sync
    console.warn('Presence update skipped:', path, error);
  }
}

export function formatFirebaseAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Authentication for project privatechat-8b649. You can sign in with Google or enable Email/Password in Firebase Console.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site or sign in with Email & Password.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Google Sign-In yet. Add it under Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/network-request-failed':
      return 'Network connection failed. Please check your internet and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default: {
      if (error instanceof Error) {
        if (error.message.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(error.message) as { error?: string };
            if (parsed.error) return parsed.error;
          } catch {
            // Fall through
          }
        }
        return error.message;
      }
      return 'Authentication failed. Please try again.';
    }
  }
}
