import { auth } from '../firebaseAdmin.js';
import { recordTiming } from '../utils/timing.js';

const AUTH_UNAVAILABLE_CODES = new Set([
    'app/network-error',
    'app/network-timeout',
    'auth/internal-error',
    'auth/insufficient-permission',
]);

export function createVerifyToken(firebaseAuth, timeoutMs = 10000) {
    return async function verifyFirebaseToken(req, res, next) {
        const startedAt = performance.now();
        const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || '')?.[1];
        const deny = (status, code, message) => {
            recordTiming(req, res, 'firebase_auth', startedAt, { outcome: code });
            if (!res.destroyed) res.status(status).json({ success: false, code, message });
        };

        if (!token) return deny(401, 'AUTH_REQUIRED', 'Please sign in to continue.');
        if (!firebaseAuth) return deny(503, 'AUTH_UNAVAILABLE', 'Sign-in verification is temporarily unavailable. Please try again later.');

        let timer;
        let decodedToken;
        try {
            const deadline = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('AUTH_TIMEOUT')), timeoutMs);
            });
            decodedToken = await Promise.race([firebaseAuth.verifyIdToken(token), deadline]);
        } catch (error) {
            if (error.message === 'AUTH_TIMEOUT' || AUTH_UNAVAILABLE_CODES.has(error.code)) {
                return deny(503, 'AUTH_UNAVAILABLE', 'Sign-in verification is taking longer than expected. Please retry.');
            }
            if (error.code === 'auth/id-token-expired') {
                return deny(401, 'AUTH_EXPIRED', 'Your session expired. Please sign in again and retry.');
            }
            return deny(401, 'AUTH_INVALID', 'Your session could not be verified. Please sign in again.');
        } finally {
            clearTimeout(timer);
        }

        recordTiming(req, res, 'firebase_auth', startedAt, { outcome: 'ok' });
        if (!res.destroyed) {
            req.user = { uid: decodedToken.uid, email: decodedToken.email, name: decodedToken.name };
            next();
        }
    };
}

export const verifyToken = createVerifyToken(auth);
