# Guía de Limpieza y Subida en PebbleHost — Villa Esmeralda

Guía práctica para dejar limpio el servidor en **PebbleHost** eliminando únicamente:
1. **`Advance Admin Log` (AAL)** independiente *(ya fusionado dentro de `VillaEsmeralda_BP/scripts/aal/`).*
2. **Visor de Chunks** externo *(no se usa).*

> **Mantener:** `VillaEsmeralda_BP`, `VillaEsmeralda_RP`, `VillaEsmeralda_Discord_BP`, `Better FPS v1.9.1` *(en subpack `default`, NO `max_fps`)*, `Java Saturation`, `Durability Viewer` y `Recolourful Containers`.

---

## Paso 1 — Detén el servidor
En el panel de **PebbleHost**, pulsa **Stop** antes de tocar cualquier carpeta o archivo JSON.

---

## Paso 2 — Qué borrar en PebbleHost

### A. Borrar `Advance Admin Log` (AAL) independiente
Ya está integrado 100% dentro de `VillaEsmeralda_BP/scripts/aal/`. Si lo dejas aparte, duplica listeners y logs.

1. En **`behavior_packs/`**, borra la carpeta de `AdvanceAdminLog` (por ejemplo `AdvanceAdminLog_BP`, `AdvanceAdminLog` o la carpeta cuyo `manifest.json` tenga UUID `d4d19ac9-7e92-4dac-b2da-0bcfa66c82a4`).
   - **NO borres** `behavior_packs/VillaEsmeralda_BP` ni `behavior_packs/VillaEsmeralda_Discord_BP`.
2. En **`resource_packs/`**, borra la carpeta de `AdvanceAdminLog` RP (cuyo `manifest.json` tenga UUID `aeea7e6a-3d3b-405d-8157-1f9006775bd6`).
3. En **`worlds/<tu_mundo>/world_behavior_packs.json`**, elimina el bloque con:
   ```json
   {
     "pack_id": "d4d19ac9-7e92-4dac-b2da-0bcfa66c82a4",
     "version": [1, 0, 5]
   }
   ```
4. En **`worlds/<tu_mundo>/world_resource_packs.json`**, elimina el bloque con:
   ```json
   {
     "pack_id": "aeea7e6a-3d3b-405d-8157-1f9006775bd6",
     "version": [1, 0, 5]
   }
   ```

### B. Borrar el Visor de Chunks externo
Como ese mod solo vive en PebbleHost (no está guardado en este repositorio), **identifícalo primero por su nombre/manifest** para no borrar `Java Saturation`, `Durability Viewer` ni `Recolourful Containers`:

1. Entra a **`resource_packs/`** (y revisa si también dejó algo en **`behavior_packs/`**).
2. Busca la carpeta cuyo nombre contenga **`chunk`**, **`border`** o **`ChunkBorder`**.
   - Si no estás seguro, abre su `manifest.json` y confirma que en `"name"` / `"description"` diga Chunk / Border.
   - Copia su `"uuid"` (el del `header`).
3. Borra esa carpeta en `resource_packs/` (y en `behavior_packs/` si también existe).
4. Abre **`worlds/<tu_mundo>/world_resource_packs.json`** (y `world_behavior_packs.json` si tenía BP) y elimina **solo** la entrada que tenga ese `"pack_id"`.

> **Importante sobre los JSON:** asegúrate de que no quede una **coma suelta** antes de `]` al final del archivo, porque si queda mal el JSON, Bedrock no carga los packs. Ejemplo válido:
> ```json
> [
>   { "pack_id": "aaa...", "version": [1, 0, 0] },
>   { "pack_id": "bbb...", "version": [1, 0, 0] }
> ]
> ```

---

## Paso 3 — Qué subir mañana en PebbleHost
- **Para actualizar el script (lo más rápido y normal):** sube y descomprime **SOLO** **`dist/VillaEsmeralda_BP_Only.zip`** en la raíz del servidor (sobreescribe `behavior_packs/VillaEsmeralda_BP` y `behavior_packs/VillaEsmeralda_Discord_BP`).
- **No necesitas resubir `VillaEsmeralda_RP_Music_PebbleHost.zip`** *(no cambió ningún audio ni textura).*
- **Si alguna vez haces instalación limpia desde cero:** usa **`dist/VillaEsmeralda_PebbleHost_Full.zip`** *(ya trae `VillaEsmeralda_RP` actualizado a `[1, 0, 7]` en `world_resource_packs.json`).*

---

## Paso 4 — Encender y verificar (1 minuto)
1. Pulsa **Start** en PebbleHost.
2. Revisa en la consola que **no haya errores rojos** de JSON o scripts.
3. Entra al juego y comprueba:
   - El **Reloj** abre con las **`5` categorías limpias** (sin lista eterna de 23 botones).
   - **AAL** sigue funcionando dentro de `VillaEsmeralda_BP` (`Panel Admin -> Auditoría AAL`).
   - En **NOMADIX**, se ven las partículas y los láseres de colores *(si no se ven, confirma que `Better FPS` no esté en subpack `max_fps`)*.
   - **`Java Saturation`** y **`Durability Viewer`** siguen viéndose normalmente.

---

## Qué ya se limpió en tu PC (`d:\PC\Descargas\Mods`)
- Se eliminó la carpeta vieja sin uso **`addons/AdvanceAdminLog/`** (el código vivo sigue en `addons/VillaEsmeralda_BP/scripts/aal/`).
- Se corrigió **`build.ps1`** para que `VillaEsmeralda_RP` apunte a la versión real **`[1, 0, 7]`** (antes decía `[1, 0, 6]`).
- Se actualizaron los artículos de **`tribunal.js`** para coincidir con la **Constitución v44**.
