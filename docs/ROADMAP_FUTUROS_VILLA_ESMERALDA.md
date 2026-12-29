# Roadmap de Futuros — Villa Esmeralda

Lista oficial de sistemas aprobados, pendientes de discutir, descartados y propuestas para **Villa Esmeralda** (PebbleHost 4GB Premium, BDS 1.26+).

---

## 1. Siguiente en Implementación (Aprobado — esperando canales/webhooks de Discord)

- **Votaciones In-Game conectadas a Discord**
  - Encuestas rápidas desde el Reloj (1 voto por jugador, cierre automático o manual).
  - Publicación automática de la votación y resultados finales en `#votaciones`.
- **Arquitectura Multi-Canal de Discord + Changelog del Mod**
  - Separación de webhooks por propósito:
    - `anuncios` -> `#anuncios` (próximos proyectos, grandes eventos, Carta de Fin de Año, changelog oficial del mod).
    - `avisos` -> `#avisos-servidor` (Ministro del Reino, Encargos Urgentes, Retos Cooperativos, Airdrops, Boxeo, La Niebla).
    - `votaciones` -> `#votaciones` (encuestas in-game y resultados).
    - `staff` -> `#staff-logs` (AAL, ajustes de admin, Bóveda llena/sin configurar, Modo Prank).
    - `#informacion` -> **100% manual** (para videos de YouTube, guías y comunicados de Julio).
  - Envío rápido de recuento de cambios / *patch notes* desde scriptevent o botón admin hacia `#anuncios` o `#avisos-servidor`.

---

## 2. En Lista de Futuros (Pendientes de discutir con el grupo)

- **Casa de Subastas y Tiendas con Esmeraldas**
  - Publicar ítems desde el Reloj por Esmeraldas o trueque seguro sin estafas.
  - Compra directa con entrega automática y registro en historial/Bóveda.
- **Gremios / Clanes y Equipos**
  - Grupos de 2 a 4 jugadores con prefijo/color en el nombre.
  - Chat privado del clan y ranking de clanes (bloques, mobs, victorias de boxeo).
- **Jefes Custom / Invasiones de Villa (Trilogía Progresiva — borrador listo para hablar con el grupo)**
  - **Altar permanente:** 1 `lodestone` (Piedra Imán) en el centro + 4 pedestales a 3 bloques (Norte, Sur, Este y Oeste). Sin marcos, ni mesa de crafteo, ni tirar ítems al suelo.
  - **Nivel 1 — *El Caballero Carmesí* (`wither_skeleton` con armadura de Netherite + `fire_resistance`, inmune al sol y al fuego):**
    - Pedestales: **4 Bloques de Hierro**. Encima del Altar: **1 bloque de Hojas (`*_leaves`)**. Inventario: **16 Bloques de Esmeralda**.
    - Llave de activación: prender la hoja con **Mechero (`flint_and_steel`)** -> la hoja arde en llamas mágicas, caen 4 rayos en los pedestales y estallido de Mazo.
  - **Nivel 2 — *El Guardián del Abismo* (`ravager` corrupto — evita zombificación en el Overworld):**
    - Pedestales: **4 Bloques de Obsidiana Llorosa (`crying_obsidian`)**. Inventario: **32 Bloques de Esmeralda**.
    - Llave de activación: tocar el Altar con **1 Fragmento de Amatista (`amethyst_shard`)** -> sonido cristalino + latidos crecientes del Warden + pulso de `darkness` + escudo con guardianes + estallido de Mazo.
  - **Nivel 3 — *El Emperador Esmeralda* (Jefe Final — `evoker` supremo, estilo *Aether*):**
    - Pedestales: **2 Bloques de Diamante** (N/S) + **2 Bloques de Oro** (E/O). Encima del Altar: **1 Bloque de Netherite**. Inventario: **64 Bloques de Esmeralda**.
    - Llave de activación: tocar el Altar/Netherite con **1 Cubo de Agua (`water_bucket`)** -> el agua **se intercepta y se absorbe al instante** (`event.cancel = true`, cero agua derramada en la arena; el cubo queda vacío con vapor y partículas), rayos en oro y diamante, pilar verde de tótem al cielo y estallido de Mazo.
  - **Mecánicas acordadas:**
    - **Cero destrucción de bloques:** los ataques usan el efecto visual/sonoro del **Mazo** (`smash_ground` + empuje radial) para dispersar partículas del suelo sin romper la arena.
    - **Cooldown global de 1 semana real (7 días):** cualquier jugador puede invocarlo en el Altar (y Admin también puede invocarlo manualmente para eventos).
    - **Botín justo (anti-robo):** recompensa según daño aportado, bono MVP y anuncio del podio con % de daño en `#anuncios`.
- **Tablón de Encargos / Bounties entre jugadores** *(movido desde propuestas)*
  - Un jugador publica un pedido (ej. "necesito 3 stacks de cuarzo") dejando una recompensa en Esmeraldas retenida en el sistema hasta que otro jugador lo entregue.

---

## 3. Descartados Permanentemente

- **Tumbas / KeepInventory**
  - *Motivo:* Se mantiene la dinámica survival clásica de perder los ítems al morir. Ya existe un addon externo, pero no se integrará en Villa Esmeralda.

---

## 4. Pendientes de Decidir / Banco de Propuestas

*(Sin duplicar los eventos que ya viven en el Calendario Mensual: Torneo de Pesca, Cápsula del Tiempo y Olimpiadas.)*

- **Spleef** *(integrable dentro de las Olimpiadas)*
  - Arena sobre bloques de nieve: todos con pala, el objetivo es romper el suelo bajo los pies de los demás hasta ser el último en pie. Cero pérdida de ítems.
- **Museo de Primeros Logros ("Primeros del Servidor")**
  - Registro histórico permanente de quién alcanzó por *primera vez* cada hito importante de la Villa (primer Dragón, primer Wither, primera Elytra, primer 16/16 en Pasaporte, primer Campeón de Boxeo, etc.) visible en el Escribano o en Discord.
- **Clima / Estaciones Ambientales Mensuales**
  - Rotación ligera de ambientación y un pequeño bono temático por mes (ej. mes de pesca, minería, cosecha o invierno) sin subir la dificultad ni molestar la jugabilidad.

---

## 5. Sistemas Recién Implementados (Referencia Rápida)

- **Airdrop: Cofre del Cielo (1 a la vez)** — `airdrop.js`
- **Reto Cooperativo Global (48h Doble XP)** — `coopGoal.js`
- **Pasaporte del Explorador (16 sellos + `[Explorador Real]`)** — `passport.js`
- **Arena de Boxeo Oficial (1v1/2v2, Anunciador por round, marcador lateral, penalizaciones)** — `boxing.js`
- **Eventos Festivos y Carta de Fin de Año de Julio** — `festivos.js`
- **Sistema de Bromas (Modo Prank opt-in)** — `pranks.js`
- **La Niebla rebalanceada (latido del Warden + darkness leve en Fase 3 + sin Creepers del cielo)** — `main.js`
- **Ranking Oficial cada 6 horas + fuente Mojang limpia (0 emojis)** — `main.js`, `aal/`
