import { GENDERS, type ProfileEditable } from "@/api/learner";

export const COUNTRIES = [
  "Pakistan",
  "United Arab Emirates",
  "Saudi Arabia",
  "Qatar",
  "Oman",
  "United Kingdom",
] as const;

export type ProfileErrors = Partial<Record<keyof ProfileEditable, string>>;

/** The same rules the server applies (PUT /api/learner/profile) — shown inline before saving. */
export function validateProfile(p: ProfileEditable): ProfileErrors {
  const e: ProfileErrors = {};
  const digits = p.phone.replace(/\D/g, "");
  if (!p.phone.trim()) e.phone = "Phone number is required.";
  else if (!/^\+?[\d\s()-]+$/.test(p.phone) || digits.length < 10 || digits.length > 15)
    e.phone = "Enter a valid phone number, e.g. +92 300 1234567.";
  if (!p.dateOfBirth) e.dateOfBirth = "Date of birth is required.";
  else {
    const dob = new Date(`${p.dateOfBirth}T00:00:00`);
    const sixteen = new Date();
    sixteen.setFullYear(sixteen.getFullYear() - 16);
    if (Number.isNaN(dob.getTime())) e.dateOfBirth = "Enter a valid date.";
    else if (dob > sixteen) e.dateOfBirth = "You must be at least 16 years old.";
    else if (dob.getFullYear() < 1920) e.dateOfBirth = "Enter a valid date.";
  }
  if (!GENDERS.includes(p.gender)) e.gender = "Choose an option.";
  if (!p.country.trim()) e.country = "Country is required.";
  else if (p.country.trim().length > 80) e.country = "Keep the country under 80 characters.";
  if (!p.city.trim()) e.city = "City is required.";
  else if (p.city.trim().length > 80) e.city = "Keep the city under 80 characters.";
  if (!p.address.trim()) e.address = "Address is required.";
  else if (p.address.trim().length > 255) e.address = "Keep the address under 255 characters.";
  return e;
}
