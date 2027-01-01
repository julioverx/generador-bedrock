# GEMINI.md — Contexto del Proyecto Villa Esmeralda

Reglas y contexto persistente para trabajar en **Villa Esmeralda** (PebbleHost 4GB Premium, BDS `1.26+`, repo `julioverx/generador-bedrock`, branch `main`).

---

## 1. Realidad Económica del Servidor (¡MUY IMPORTANTE!)
A la hora de **balancear premios, multas, indemnizaciones, precios o sanciones**, ten siempre en cuenta que la comunidad es de **~4 jugadores muy ricos (endgame)** — incluso los nuevos suelen tener armadura de netherita regalada:

| Recurso | Disponibilidad real | Motivo |
| :--- | :--- | :--- |
| **Esmeraldas / Bl. Esmeralda** | **Fácil / Abundante** | Trading Hall activo + premios frecuentes. |
| **Hierro / Bl. Hierro** | **Fácil / Infinito** | Granja automática de hierro. |
| **Diamantes / Bl. Diamante** | **Muy fácil** | Elytras + Herramientas Míticas + Encargos del Ministro y misiones difíciles pagan en diamantes/bloques. |
| **Netherita (Lingotes / Bloques)** | **ÚNICO recurso difícil** | **No** se puede farmear de forma ultra fácil; es la verdadera moneda de peso para sanciones graves, rehabilitaciones y premios top. |

### Reglas de balance y redacción de sanciones
1. **Proporcional a la riqueza:** no pongas multas simbólicas tipo `32 esmeraldas` ni `10 diamantes`. Usa **Bloques de Esmeralda**, **Bloques de Diamante** y, para faltas medias/graves, **Lingotes o Bloques de Netherita**.
2. **Cero rangos ambiguos:** nunca escribas `"32 a 64 diamantes"` ni `"X o Y"`. Siempre fija **un número exacto único** (ej. **`64` Diamantes**, **`16` Bloques de Diamante**, **`4` Lingotes de Netherita**).
3. **Granjas y `[Modo Granja AFK]`:**
   - **NO** es obligatorio en granjas donde **solo se recogen ítems de un cofre** (granja de hierro, grinder pasivo de mobs) porque no inflan `MobsKilled` ni rachas.
   - **SÍ** es obligatorio en granjas donde el jugador **mata activamente con arma/lanza** para subir XP o bajas (especialmente la **granja de XP de silverfish con lanza**).

---

## 2. Herramientas y Reliquias Míticas del Servidor
### Contratos Semanales Míticos (`main.js`)
- `Espada Mítica Divina` *(Fuerza II Pasiva)*
- `Pico Mítico Divino` *(Prisa II Pasiva)*
- `Azada Mítica Divina` + `Hacha Mítica Divina` *(Prisa II Pasiva)*
- `Botas Míticas Divinas` *(Velocidad II + Regeneración I)*
- `Pechera Mítica Divina` *(Resistencia II)*
- `Casco Mítico Divino` *(Visión Nocturna + Gracia de Delfín)* + `Tridente Mítico Divino`
- `Set Mítico Divino` *(Espada + Pico + Polainas)*

### Reliquias Míticas de Jefes del Altar (`bosses.js`)
- Tier 1 MVP: `Espada Mitica Carmesi` *(Filo V, Aspecto Igneo II, Botin III, Irromp III, Reparacion + Fuerza II + Res Fuego)*
- Tier 2 MVP: `Polainas Miticas del Abismo` *(Prot IV, Sigilo Veloz III, Espinas III, Irromp III, Reparacion + Vel I + Res I + Inmune a Oscuridad)*
- Tier 3 MVP: `Mazo Mitico del Emperador` *(Densidad V, Brecha IV, Irromp III, Reparacion + Fuerza II + Salto II)* + `Pechera Mitica Imperial` *(Prot IV, Espinas III, Irromp III, Reparacion + Res II + Regen I)*

---

## 3. Reglas Técnicas del Proyecto
- Responder siempre en **español** (conciso y claro).
- En scripts JS / UI Bedrock: **cero emojis**, **cero caracteres `> U+00FF`**, y **nunca** usar iconos inválidos (`textures/items/barrier`, `textures/items/bell`, `textures/items/lapis_lazuli`, `textures/items/beacon`, `textures/items/dye_powder_magenta`).
- No añadir mecánicas nuevas innecesarias: el servidor es pequeño (~4 amigos) y se prioriza estabilidad, disfrute y construcción de la villa.
- Mantener UUIDs estables: `VillaEsmeralda_BP` (`a2b13f89-4e78-4a92-b521-82782b6b1001`), `VillaEsmeralda_RP` (`a2b13f89-4e78-4a92-b521-82782b6b2001`, `[1, 0, 7]`).
- `AdvanceAdminLog` ya está fusionado dentro de `addons/VillaEsmeralda_BP/scripts/aal/` (no recrear carpeta standalone).
- Antes de subir cambios: `node --check`, escaneo `CODE_HITS=0`, `build.ps1` y verificar `0` backslashes en `dist/VillaEsmeralda_BP_Only.zip`.
- Shell en Windows: **PowerShell 5.1** (usar `;` y comprobar `$LASTEXITCODE`, nunca `&&` ni `||`).
