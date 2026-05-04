"use server";
import { cookies } from "next/headers";
import { createClient } from "redis";

let redisClient = null;

async function getRedis() {
  if (redisClient) return redisClient;
  if (!process.env.REDIS_URL) return null;
  
  try {
    redisClient = createClient({ url: process.env.REDIS_URL });
    await redisClient.connect();
    return redisClient;
  } catch (e) {
    console.error("Redis connection error", e);
    return null;
  }
}

export async function login(email, password) {
  if (email === process.env.ADMIN_EMAIL && password === process.env.ADMIN_PASSWORD) {
    const cookieStore = await cookies();
    cookieStore.set("auth", "yes", { httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 7 });
    return { success: true };
  }
  return { success: false, error: "Invalid email or password" };
}

export async function logout() {
  const cookieStore = await cookies();
  cookieStore.delete("auth");
}

export async function checkAuth() {
  const cookieStore = await cookies();
  return cookieStore.get("auth")?.value === "yes";
}

// ─── Database Actions ────────────────────────────────────────────────────────
export async function getAppData() {
  const isAuth = await checkAuth();
  if (!isAuth) return null;
  const redis = await getRedis();
  if (!redis) return null;
  
  try {
    const rawCo = await redis.get('billing-co-v1');
    const rawInv = await redis.get('billing-invoices-v1');
    const rawCtr = await redis.get('billing-counter-v1');
    
    return { 
      co: rawCo ? JSON.parse(rawCo) : null, 
      invoices: rawInv ? JSON.parse(rawInv) : null, 
      counter: rawCtr || null 
    };
  } catch(e) { return null; }
}

export async function saveCompanyData(co) {
  const isAuth = await checkAuth();
  if (!isAuth) return false;
  const redis = await getRedis();
  if (!redis) return false;
  
  await redis.set('billing-co-v1', JSON.stringify(co));
  return true;
}

export async function saveInvoiceData(invoices, counter) {
  const isAuth = await checkAuth();
  if (!isAuth) return false;
  const redis = await getRedis();
  if (!redis) return false;
  
  await redis.set('billing-invoices-v1', JSON.stringify(invoices));
  await redis.set('billing-counter-v1', String(counter));
  return true;
}
