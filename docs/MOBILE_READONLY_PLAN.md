# Plan de Arquitectura — Visor Móvil Gratuito de Solo Lectura (AEGIS + Strata)

Este documento define el esquema técnico y de diseño responsivo táctil para la futura versión móvil gratuita (**AEGIS Mobile Reader**), pensada exclusivamente para **consultar Finanzas y leer documentos de Strata** sincronizados desde la cuenta global en Supabase, sin depender de mouse ni pantalla grande.

---

## 1. Principios de Diseño y Alcance (Free · Solo Lectura)

1. **Solo lectura estricta (Sin riesgo de desincronización de escritorio)**:
   - La app móvil **no escribe** directamente sobre `command_state.json`, ni altera reglas fijas, árboles o archivos `.strata` binarios/ricos.
   - Consume el paquete ligero **`mobile_readonly.json`** (`schema: "aegis.mobile.readonly.v1"`) que el cliente de escritorio sube automáticamente al sincronizar con Supabase.
2. **Cuenta Global Unificada (Supabase)**:
   - Autenticación compartida mediante el mismo proyecto definido en `core/conexion_nube.json`.
   - Cada usuario accede únicamente a su prefijo privado protegido por **Row-Level Security (RLS)** en Supabase Storage: `<bucket>/<auth.uid()>/mobile_readonly.json` y sus documentos sincronizados.
   - El estado de plan (`free` vs `pro`) siempre se resuelve en servidor (`/rest/v1/profiles`); **la vista móvil de lectura de Finanzas y Strata forma parte permanente del plan Free**.

---

## 2. Sistema de Breakpoints y Layout Táctil (Mobile-First)

| Breakpoint | Dispositivo objetivo | Disposición principal |
| :--- | :--- | :--- |
| `<= 480px` | Teléfonos compactos (portrait) | 1 columna fluida, tarjetas edge-to-edge con padding de `14px`, gráficos con altura adaptativa (`220px`) y tooltip táctil fijado arriba del gráfico (`pointerdown`). |
| `481px – 767px` | Teléfonos grandes / Foldables | Rejilla KPI `2 columnas` compactas, carrusel horizontal con `scroll-snap-type: x mandatory` para billeteras y metas. |
| `768px – 1023px` | Tablets / Landscape | Split ligero `2 columnas` en Finanzas y índice lateral colapsable (`drawer` deslizable) en documentos de Strata. |

### Reglas Ergonométricas Obligatorias (Cero Mouse)
- **Área táctil mínima `48x48px`** en todos los botones, filas clicables, selectores de mes y pestañas (cumpliendo WCAG 2.2 / Material Touch Targets, evitando botones `hover-only`).
- **Sin `hover` obligatorio**: todos los tooltips de gráficos de barras/líneas y explicaciones `(?)` se activan con **toque (`click`/`pointerdown`)** y se cierran tocando fuera o deslizando.
- **Safe Area & Pulgar (`env(safe-area-inset-bottom)`)**: la navegación principal vive abajo, al alcance natural del pulgar.

---

## 3. Navegación Inferior (Bottom Tab Bar) y Gestos

```
+-------------------------------------------------------+
|  AEGIS Reader      [Perfil: Nivel X]     [↻ Sync]     |  <- Topbar mínimo 56px
+-------------------------------------------------------+
|                                                       |
|   Contenido scrollable con pull-to-refresh            |
|   (Gráficos Finanzas / Lector Strata / Resumen Hoy)   |
|                                                       |
+-------------------------------------------------------+
|  [ Finanzas ]   [ Documentos Strata ]   [ Resumen ]   |  <- Bottom Bar >= 56px
+-------------------------------------------------------+
```

1. **Pestaña 1 · Finanzas (Solo Lectura)**:
   - Tarjeta Hero con **Saldo Neto**, **Ingresos del Mes**, **Egresos del Mes** y **Tasa de Ahorro (%)** (`finance.net_balance_cents`, `month_income_cents`, `month_expense_cents`).
   - Deslizador horizontal (`scroll-snap`) de billeteras y progreso visual de **Metas de Ahorro**.
   - Gráfico táctil de **Evolución Mensual (Últimos 12 meses)** (`finance.monthly_series`): al tocar o arrastrar el dedo horizontalmente sobre el SVG, un marcador vertical muestra el monto exacto de ingresos vs egresos de ese mes en la cabecera del gráfico (sin depender de `mouseover`).
2. **Pestaña 2 · Documentos Strata (Lector Responsivo)**:
   - Lista buscable de los documentos `.strata` sincronizados (`strata_documents`: título, palabras, fecha, extracto).
   - Al abrir un documento, se renderiza en **modo lectura fluida móvil** (`font-size` ajustable con pellizco o botones `A- / A+` de `48px`, `max-width: 68ch`, sin barra de cinta pesada ni regla horizontal de escritorio).
   - Recuerda localmente la última posición de lectura (`scroll`) por documento.
3. **Pestaña 3 · Resumen y Cuenta**:
   - Lectura rápida del estado del operador (`Nivel`, `XP`, `Racha actual`, tareas pendientes ordenadas por fecha `due_date`).
   - Estado de última sincronización (`generated_at`) + botón táctil de **Actualizar datos desde la nube** y **Cerrar sesión**.

---

## 4. Seguridad, Caché Offline y Contrato de Datos

- **Contrato `aegis.mobile.readonly.v1`** generado por `core/cloud_auth.py` (`AegisCloudManager.build_mobile_readonly_snapshot()`):
  - Tamaño reducido (típico `< 150 KB`, límite máximo `25 MB`), ideal para redes móviles 4G/5G.
  - Excluye secretos, tokens, historial completo de backups binarios o rutas absolutas del equipo de escritorio.
- **Modo Offline en Móvil**:
  - La última copia descargada de `mobile_readonly.json` se guarda en almacenamiento local cifrado / sandbox del navegador o app híbrida (`IndexedDB` / `SecureStore`), permitiendo consultar gráficos y textos sin conexión con badge `"Última sincronización: <fecha>"`.
- **Política RLS en Supabase Storage**:
  - Lectura (`SELECT`) y escritura (`INSERT/UPDATE`) restringidas exclusivamente a `bucket_id = 'strata-projects'` cuando `(storage.foldername(name))[1] = auth.uid()::text`.
