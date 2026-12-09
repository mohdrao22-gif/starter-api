import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import dotenv from 'dotenv';
import { pool } from './db.js';

dotenv.config();

// 1. Initialize Firebase Admin safely using Base64
if (getApps().length === 0) {
  try {
    const base64String = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    
    if (!base64String) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_BASE64 is missing from .env");
    }

    // Decode the Base64 string back into JSON
    const decodedString = Buffer.from(base64String, 'base64').toString('utf8');
    const serviceAccount = JSON.parse(decodedString);
    
    // Fix the newlines in the private key
    if (serviceAccount.private_key) {
      serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
    }

    initializeApp({
      credential: cert(serviceAccount)
    });
    console.log("✅ Firebase Admin initialized successfully.");
  } catch (error) {
    console.error("❌ Firebase Admin initialization error:", error.message);
  }
}

// 2. Export the middleware
export const requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1];

  try {
    // Verify the token with Firebase
    const decodedToken = await getAuth().verifyIdToken(token);
    req.user = decodedToken; 

    // 3. Auto-create user in Postgres if they don't exist
    const result = await pool.query(
      `INSERT INTO users (firebase_uid, email, role) 
       VALUES ($1, $2, 'customer') 
       ON CONFLICT (firebase_uid) DO NOTHING 
       RETURNING *`,
      [req.user.uid, req.user.email || '']
    );

    next();
  } catch (error) {
    // Print the FULL error object, not just the message
    console.error("Auth Error:", error); 
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};