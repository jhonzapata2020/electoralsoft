-- ============================================================================
-- PSP_ELECTORAL — Revisión de RLS en Supabase (ESTADO: BLOQUEADO PARA EJECUCIÓN CIEGA)
-- NO EJECUTAR CAMBIOS DESTRUCTIVOS SIN INSPECCIONAR PRIMERO LAS POLÍTICAS ACTUALES
-- ============================================================================
--
-- MOTIVO DEL BLOQUEO:
--   No conocemos las políticas RLS ni los privilegios actuales en tu instancia
--   real de Supabase. Un script que borre indiscriminadamente todas las políticas
--   existentes en `votantes` y `usuarios_sistema` podría romper integraciones,
--   vistas, triggers o procesos externos que hoy dependan de alguna política.
--
-- ARQUITECTURA DE ESTA APLICACIÓN:
--   * Esta app usa cookie propia HttpOnly (firmada con AUTH_SESSION_SECRET) y
--     accede a Supabase exclusivamente desde rutas API de servidor con
--     SUPABASE_SERVICE_ROLE_KEY.
--   * NO uses políticas basadas en auth.uid(), porque los usuarios no inician
--     sesión con Supabase Auth.
--
-- ============================================================================
-- PASO 1 (SOLO LECTURA — SEGURO PARA EJECUTAR MANUALMENTE EN SQL EDITOR):
-- Inspecciona el estado actual antes de modificar nada.
-- ============================================================================

-- 1A. Ver si RLS está habilitado actualmente en votantes y usuarios_sistema
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('votantes', 'usuarios_sistema');

-- 1B. Listar políticas existentes (para revisar una por una, NO borrar a ciegas)
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('votantes', 'usuarios_sistema')
ORDER BY tablename, policyname;

-- 1C. Listar permisos actuales otorgados a anon y authenticated
SELECT
  table_schema,
  table_name,
  grantee,
  privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('votantes', 'usuarios_sistema')
  AND grantee IN ('anon', 'authenticated')
ORDER BY table_name, grantee, privilege_type;

-- ============================================================================
-- PASO 2 (BLOQUEADO — SOLO TRAS REVISAR EL PASO 1 Y CONFIRMAR DESPLIEGUE):
-- Una vez revisado el Paso 1 y confirmado que ningún cliente externo usa
-- anon/authenticated sobre estas tablas, habilita RLS y elimina explícitamente
-- SOLO las políticas permisivas identificadas por nombre (sin bucles genéricos):
--
--   ALTER TABLE public.votantes ENABLE ROW LEVEL SECURITY;
--   ALTER TABLE public.usuarios_sistema ENABLE ROW LEVEL SECURITY;
--   REVOKE ALL ON TABLE public.votantes FROM anon, authenticated;
--   REVOKE ALL ON TABLE public.usuarios_sistema FROM anon, authenticated;
--   -- DROP POLICY "<nombre_exacto_revisado>" ON public.votantes;
--   -- DROP POLICY "<nombre_exacto_revisado>" ON public.usuarios_sistema;
-- ============================================================================
