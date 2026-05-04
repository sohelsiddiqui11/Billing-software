"use server";
import { cookies } from "next/headers";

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
