-- ============================================================================
-- MIGRACIÓN IDEMPOTENTE DE AUTENTICACIÓN SEGURA (PSP_ELECTORAL)
-- Ejecutar en el SQL Editor de Supabase antes de desplegar / probar el login.
-- ============================================================================

-- 0. Extensión pgcrypto para hashear con bcrypt usuarios ya existentes en la BD
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Agregar columna password_hash si aún no existe
ALTER TABLE public.usuarios_sistema
  ADD COLUMN IF NOT EXISTS password_hash TEXT;

-- 2. Migrar a password_hash cualquier usuario existente que aún tuviera contraseña
--    en texto plano en `correo` ('pwd:...' o '...:::...') o sin hash asignado.
UPDATE public.usuarios_sistema
SET password_hash = CASE
  WHEN correo LIKE 'pwd:%' THEN
    crypt(trim(substring(correo FROM 5)), gen_salt('bf', 10))
  WHEN correo LIKE '%:::%' THEN
    crypt(trim(split_part(correo, ':::', 2)), gen_salt('bf', 10))
  ELSE
    crypt(trim(documento), gen_salt('bf', 10))
END
WHERE password_hash IS NULL OR trim(password_hash) = '';

-- 3. Limpiar cualquier contraseña en texto plano guardada en la columna `correo`
UPDATE public.usuarios_sistema
SET correo = CASE
  WHEN correo LIKE 'pwd:%' THEN NULL
  WHEN correo LIKE '%:::%' THEN NULLIF(trim(split_part(correo, ':::', 1)), '')
  ELSE correo
END
WHERE correo LIKE 'pwd:%' OR correo LIKE '%:::%';

-- 4. Insertar o actualizar los usuarios base que estaban en LOCAL_FALLBACK_USERS
--    con sus hashes bcrypt reales para garantizar que conserven su acceso actual.
INSERT INTO public.usuarios_sistema (
  id,
  documento,
  nombre_completo,
  telefono,
  correo,
  password_hash,
  rol,
  zona,
  junta_directiva_id,
  corregimiento_id,
  vereda_id,
  meta_minima,
  is_active
)
VALUES
  (
    '0527efe3-623c-4522-a8f1-5efbf4d809a6',
    '1001',
    'Janier Lloreda Valencia',
    '3001234567',
    NULL,
    '$2b$10$ml.AFeXBmC4ry0MVyBphl.07RbRV.Tk.rDxIpyUofwpKXtEG7CKEi',
    'gerente_general',
    'urbano',
    NULL,
    NULL,
    NULL,
    20000,
    true
  ),
  (
    '4e7df4ad-99e7-4200-a164-654d5586b98a',
    '1002',
    'Coordinador General',
    '3002345678',
    NULL,
    '$2b$10$tbkAqMnqG719nce4r5QRb.49E0V1e7/46i4g3xTH6AdeLEi6EnhH.',
    'coordinador',
    'urbano',
    NULL,
    NULL,
    NULL,
    10000,
    true
  ),
  (
    'e3d7717e-9331-4853-b464-e4d102754cdd',
    '1003',
    'Secretaria General',
    '3003456789',
    NULL,
    '$2b$10$taJ8ycn0FsMYAtEXwBJF2OIzi9qPS6eKtwoJpUa6I2XYscWTFIukK',
    'secretaria_general',
    'urbano',
    NULL,
    NULL,
    NULL,
    5000,
    true
  ),
  (
    '63e02c75-4659-472a-9608-14bec2ac8645',
    '1004',
    'Secretaria Equipo Operativo 1',
    '3004567890',
    NULL,
    '$2b$10$iDdxK0ozkWEkRbW5SYWsn.5inbbbFNUk/oXux0kH7BpemlLPY/MmK',
    'secretaria',
    'urbano',
    1,
    NULL,
    NULL,
    500,
    true
  ),
  (
    'abef0122-b8b4-40ba-b8ea-f3f4f585c590',
    '1005',
    'Líder Equipo Operativo 1',
    '3005678901',
    NULL,
    '$2b$10$qCifsaajfgLyR14eoZA95.7xFRL5DIJiTU9uA0glX1fT1CFs6u/tG',
    'lider_junta_directiva',
    'urbano',
    1,
    NULL,
    NULL,
    25,
    true
  ),
  (
    '3c3b104c-3893-42b6-933e-61a27c74dc0a',
    '1006',
    'Líder Barrial El Bosque',
    '3006789012',
    NULL,
    '$2b$10$D0ZhfiG0680Bd9qxlAJpRO/WdzE5VBg1wmFIS6QHxT.zyJ.JRACK6',
    'lider_barrial',
    'urbano',
    1,
    NULL,
    NULL,
    10,
    true
  ),
  (
    'afb04d33-5269-42f3-b989-7226823fee9e',
    '1007',
    'Líder Veredal Currulao',
    '3007890123',
    NULL,
    '$2b$10$KsRw6Tg/F4p/sb7cvYtt9uNte9fGIRB.bybvh7gVS.eK2qShPAogi',
    'lider_veredal',
    'rural',
    NULL,
    1,
    1,
    15,
    true
  )
ON CONFLICT (documento) DO UPDATE SET
  nombre_completo = EXCLUDED.nombre_completo,
  telefono = EXCLUDED.telefono,
  correo = NULL,
  password_hash = EXCLUDED.password_hash,
  rol = EXCLUDED.rol,
  zona = EXCLUDED.zona,
  junta_directiva_id = EXCLUDED.junta_directiva_id,
  corregimiento_id = EXCLUDED.corregimiento_id,
  vereda_id = EXCLUDED.vereda_id,
  meta_minima = EXCLUDED.meta_minima,
  is_active = EXCLUDED.is_active;
