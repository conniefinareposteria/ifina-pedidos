# Pruebas de la validación de transferencias (Edge Function bright-task)

Simula la base de datos, la IA y Banxico (con redirección 307, cookies, fecha de operación, límite de consultas,
pago identificado sin CEP, en proceso y devuelta) y corre 54 casos de caja, liga de caja, liga de pedido y revisar.

    cd pruebas/transferencias
    cp ../../supabase/validar-transferencia.ts f.mts
    sed -i 's#^import { createClient } from "npm:@supabase/supabase-js@2";#const createClient = () => globalThis.__ADMIN;#' f.mts
    node --experimental-strip-types pruebas.mjs

Referencia de cómo se consulta Banxico: librería pública cuenca-mx/cep-python (respuestas reales grabadas en sus pruebas).
