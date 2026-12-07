import { formatTitleCase } from './formatters';

export interface ParsedVoterMeta {
  profesion: string | null;
  fecha_nacimiento: string | null;
  correo: string | null;
}

/**
 * Extrae profesión, fecha de nacimiento (`cumple:YYYY-MM-DD`) y correo real
 * desde el campo serializado `correo` almacenado en Supabase.
 */
export function parseVoterMetadata(rawCorreo?: string | null): ParsedVoterMeta {
  if (!rawCorreo) {
    return { profesion: null, fecha_nacimiento: null, correo: null };
  }

  let profesion: string | null = null;
  let fecha_nacimiento: string | null = null;
  const emailParts: string[] = [];

  const segments = rawCorreo.split('|').map((s) => s.trim()).filter(Boolean);

  for (const seg of segments) {
    if (seg.startsWith('prof:')) {
      const val = seg.slice(5).trim();
      if (val) profesion = formatTitleCase(val);
    } else if (seg.startsWith('cumple:')) {
      const val = seg.slice(7).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        fecha_nacimiento = val;
      }
    } else if (seg.includes('@')) {
      emailParts.push(seg);
    } else if (!profesion && segments.length === 1) {
      // Compatibilidad con registros antiguos donde `correo` guardaba solo la profesión
      profesion = formatTitleCase(seg);
    }
  }

  return {
    profesion,
    fecha_nacimiento,
    correo: emailParts.length > 0 ? emailParts.join(' ') : null,
  };
}

/**
 * Serializa profesión, fecha de nacimiento y correo en una sola cadena
 * compatible con la columna `correo` de Supabase.
 */
export function serializeVoterMetadata(input: {
  profesion?: string | null;
  fecha_nacimiento?: string | null;
  correo?: string | null;
}): string | null {
  const parts: string[] = [];

  const formattedProf = input.profesion && input.profesion.trim()
    ? formatTitleCase(input.profesion.trim())
    : null;
  if (formattedProf) {
    parts.push(`prof:${formattedProf}`);
  }

  const dob = input.fecha_nacimiento && input.fecha_nacimiento.trim()
    ? input.fecha_nacimiento.trim()
    : null;
  if (dob && /^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    parts.push(`cumple:${dob}`);
  }

  if (input.correo && input.correo.trim()) {
    const cleanEmail = parseVoterMetadata(input.correo).correo || input.correo.trim();
    if (cleanEmail && cleanEmail.includes('@')) {
      parts.push(cleanEmail);
    }
  }

  return parts.length > 0 ? parts.join(' | ') : null;
}

/**
 * Calcula si una fecha `YYYY-MM-DD` cumple años hoy o en el mes actual (hora Colombia).
 */
export function getBirthdayStatus(fechaNacimiento?: string | null): {
  isToday: boolean;
  isThisMonth: boolean;
  dayMonthLabel: string;
  ageTurning: number | null;
} {
  if (!fechaNacimiento || !/^\d{4}-\d{2}-\d{2}$/.test(fechaNacimiento)) {
    return { isToday: false, isThisMonth: false, dayMonthLabel: '', ageTurning: null };
  }

  const [yStr, mStr, dStr] = fechaNacimiento.split('-');
  const birthYear = Number(yStr);
  const birthMonth = Number(mStr);
  const birthDay = Number(dStr);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const currentDay = now.getDate();

  const months = [
    'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
    'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
  ];

  const isThisMonth = birthMonth === currentMonth;
  const isToday = isThisMonth && birthDay === currentDay;
  const dayMonthLabel = `${String(birthDay).padStart(2, '0')} ${months[birthMonth - 1] || mStr}`;
  const ageTurning = birthYear > 1900 && birthYear <= currentYear ? currentYear - birthYear : null;

  return { isToday, isThisMonth, dayMonthLabel, ageTurning };
}
