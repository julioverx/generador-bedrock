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

- **Gremios / Clanes y Equipos**
  - Grupos de 2 a 4 jugadores con prefijo/color en el nombre.
  - Chat privado del clan y ranking de clanes (bloques, mobs, victorias de boxeo).
- **Tablón de Encargos / Bounties entre jugadores** *(movido desde propuestas)*
  - Un jugador publica un pedido (ej. "necesito 3 stacks de cuarzo") dejando una recompensa en Esmeraldas retenida en el sistema hasta que otro jugador lo entregue.
- **Olimpiadas Cronometradas (Carrera de Botes en Hielo + Torneo de Pesca)**
  - Pista de hielo con récords históricos y torneo cronometrado de pesca.
- **Moneda Propia de Villa Esmeralda + Banco (`VillaPay`)** *(en pausa — Temporada 2)*
  - Ítem personalizado (`villa:moneda_esmeralda` o similar) diseñado por Julio en Illustrator/Photoshop (PNG transparente `16x16` o `32x32`), respaldado con valor fijo en Esmeraldas/Diamantes dentro del Banco (versión física + saldo digital en el Reloj).
  - Requiere actualizar tanto el BP como el RP una sola vez cuando se decida implementar.
- **Enfermería / NPC Curandero** *(en pausa — para etapa más enfocada en rol)*
  - Mover/duplicar la `[Poción de Rehabilitación]` a un NPC Curandero propio cuando la enfermería esté construida. *(Hoy ya funciona directamente desde el Ministro del Reino.)*

---

## 3. Descartados Permanentemente

- **Tumbas / KeepInventory**
  - *Motivo:* Se mantiene la dinámica survival clásica de perder los ítems al morir. Ya existe un addon externo, pero no se integrará en Villa Esmeralda.

---

## 4. Pendientes de Decidir / Banco de Propuestas

- **Spleef** *(integrable dentro de las Olimpiadas)*
  - Arena sobre bloques de nieve: todos con pala, el objetivo es romper el suelo bajo los pies de los demás hasta ser el último en pie. Cero pérdida de ítems.
- **Fondo de Obras Públicas** *(en espera)*
- **Red de Viaje Rápido (solo lugares públicos)** *(en espera)*

---

## 5. Sistemas Recién Implementados (Referencia Rápida)

- **Casa de Subastas Segura (5% impuesto -> Bóveda)** — `auctions.js`
- **Tribunal y Juicios (denuncias, sentencias y fianzas auto-liberan)** — `tribunal.js`
- **Museo de Primeros Logros (10 récords)** — `museum.js`
- **Estaciones Ambientales (+25% bono en misiones diarias)** — `seasons.js`
- **Apuestas Oficiales en Boxeo** — `boxing.js`
- **Discoteca con Gerente/DJ, luces sutiles y Barra de Tragos** — `discoteca.js` (`scriptevent villa:disco`)
- **Cronómetro Lateral (Sidebar) en Duelos PvP + KO Amistoso a 2 corazones** — `duels.js`
- **Trilogía de Jefes Custom del Altar + Reliquias Míticas** — `bosses.js` (ver [GUIA_RUINAS_Y_JEFES_VILLA_ESMERALDA.md](GUIA_RUINAS_Y_JEFES_VILLA_ESMERALDA.md))
- **Airdrop: Cofre del Cielo (1 a la vez)** — `airdrop.js`
- **Reto Cooperativo Global (48h Doble XP)** — `coopGoal.js`
- **Pasaporte del Explorador (16 sellos + `[Explorador Real]`)** — `passport.js`
- **Arena de Boxeo Oficial (1v1/2v2, Anunciador por round, marcador lateral, penalizaciones)** — `boxing.js`
- **Eventos Festivos y Carta de Fin de Año de Julio** — `festivos.js`
- **Sistema de Bromas (Modo Prank opt-in)** — `pranks.js`
- **La Niebla rebalanceada (latido del Warden + darkness leve en Fase 3 + sin Creepers del cielo)** — `main.js`
- **Ranking Oficial cada 6 horas + fuente Mojang limpia (0 emojis)** — `main.js`, `aal/`
