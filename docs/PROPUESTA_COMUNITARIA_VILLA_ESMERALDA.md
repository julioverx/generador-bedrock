# Propuesta Comunitaria y Auditoría Legal — Villa Esmeralda (Rumbo a v44)

> **Propósito de este documento:** Guía clara y votable para discutir en la reunión con los muchachos antes de programar los nuevos sistemas y promulgar la **Constitución Magna v44**.

---

## Índice

1. [Evento Oficial de Boxeo (Arena de Villa Esmeralda)](#1-evento-oficial-de-boxeo-arena-de-villa-esmeralda)
2. [Eventos Festivos, Amigo Secreto y Calendario Anual (12 Meses)](#2-eventos-festivos-amigo-secreto-y-calendario-anual-12-meses)
3. [Sistema de Bromas Legales (Código Prank estilo EliteCraft)](#3-sistema-de-bromas-legales-código-prank-estilo-elitecraft)
4. [Auditoría Completa de la Constitución Magna (v43 → v44)](#4-auditoría-completa-de-la-constitución-magna-v43--v44)
5. [Checklist de Acuerdos para la Reunión](#5-checklist-de-acuerdos-para-la-reunión)

---

## 1. Evento Oficial de Boxeo (Arena de Villa Esmeralda)

Mantenemos la esencia clásica del servidor (**sin armadura, sin armas, solo Casco Rojo vs Casco Azul y 1 Manzana Dorada**), pero automatizado por el servidor para que sea justo, emocionante y digno de transmisión en Discord.

### 1.1 Medidas Recomendadas para Construir el Ring

No es obligatorio construirlo antes de programarlo ni pasar coordenadas a mano: el script permitirá **marcar el ring in-game en 3 clics** desde el Reloj Admin (`Esquina Roja`, `Esquina Azul` y `Centro + Radio`).

| Elemento | Medida Ideal | Razón Técnica |
| :--- | :--- | :--- |
| **Piso interior libre** (dentro de las cuerdas) | **`11×11`** (mín. `9×9`) | Número impar para centro exacto; permite esquivar y correr por power-ups sin dejar que alguien solo huya en círculos. |
| **Zona de Power-Ups** | **`9×9` interna** (margen de 1 bloque) | Los power-ups nunca aparecen pegados a las cuerdas ni fuera del ring. |
| **Esquinas** | Diagonal opuesta (lana/concreto **rojo** y **azul**) | Claridad visual y teletransporte exacto en cada round. |
| **Altura libre** | Mínimo **4–5 bloques** | Evita golpes en el techo al saltar o recibir empuje. |
| **Cofres de vestuario y gradas** | A partir de **2 bloques fuera** de las cuerdas | La barrera anti-intrusos solo saca a quien salte adentro; espectadores hasta 25 bloques ven el marcador en vivo. |

### 1.2 Modos de Combate (Solo 2)

- **Boxeo Clásico:** Puño limpio + Casco de Cuero Rojo o Azul + 1 Manzana Dorada + Vida extra (`health_boost`).
- **Modo Peso Pesado:** Igual que el Clásico, pero con **doble barra de vida (20 corazones)** + **Lentitud I** + **Fuerza I** (golpes lentos y demoledores).

### 1.3 Estructura de Rounds, Adrenalina y Power-Ups

- **3 Rounds cronometrados** (propuesta por defecto: **60s por round** + **15s de descanso** en esquina).
- **K.O. instantáneo:** Si un boxeador cae noqueado en el Round 1 o Round 2, **la pelea termina al instante**.
- **Descanso con recuperación:** Si suena la campana de fin de round y ambos siguen en pie, vuelven a sus esquinas, se bloquean los golpes durante el descanso y regeneran vida (propuesta: **50%** o **100%** según acuerden) para dar oportunidad de remontar.
- **Adrenalina ("Último Aliento"):** Integrada en el mismo combate (no es un modo aparte). Se activa **únicamente en el Round 3** cuando un peleador baja de **4 corazones**: destello + **Velocidad I y Fuerza I por 6 segundos** (una vez por pelea).
- **Power-Ups Aleatorios:** Aparece una columna de partículas brillantes en un punto **aleatorio dentro del ring**. El primero en pisarla recibe un bono temporal: **Fuerza I**, **Velocidad II** o **1 golpe con Empuje fuerte**.
- **Decisión de los Jueces:** Si terminan los 3 rounds sin K.O., el script cuenta los **golpes conectados** y la vida restante para declarar al ganador por puntos.

### 1.4 Nocaut Técnico (TKO) — Sin Perder Inventario ni XP

- El combate termina al llegar a **≤ 1 corazón** (el golpe letal se intercepta justo antes de morir).
- **Efecto cinematográfico de K.O.:** al noqueado le cae **Ceguera** + **Mareo/Tambaleo (`nausea`)** + **Lentitud**, salen **partículas de explosión**, suena **campana triple + trueno** y aparece el título gigante **`[¡K.O.!]`** para todo el estadio.
- **Inventario 100% seguro:** Se recomienda guardar las cosas en los cofres del vestuario por orden, **pero aunque alguien suba con su mochila el script jamás borra nada** (no se toca el `keepInventory` global del servidor):
  - Bloquea usar armas, escudos, tótems, pociones y cambiar de armadura.
  - Si lleva casco puesto, se guarda temporalmente en su mochila y se le equipa el Casco Rojo/Azul automático; al terminar se devuelve todo.

### 1.5 Estadio Vivo y Recompensas

- **Barrera anti-intrusos:** si un espectador salta dentro del ring, el sistema lo saca suavemente al borde.
- **Marcador en tiempo real (Actionbar):** visible para los 2 peleadores y espectadores cercanos (`[ROJO] 14 HP  vs  [AZUL] 11 HP | Round 2/3 - 0:38`).
- **Puedes pelear tú también (Admin):** el script hace de árbitro automático.
- **Registro y prestigio:** contador de victorias/K.O., título desbloqueable **`[Campeon de Boxeo]`** en el Reloj, anuncio automático al canal público de **Discord** y **premio configurable** en Esmeraldas.

### 1.6 Decisiones Pendientes para Votar (Boxeo)

- [ ] **Premio oficial por pelea / torneo:** ¿cuántas Esmeraldas o ítems (o editable cada vez desde el menú Admin)?
- [ ] **Duración de cada round:** `45s` / `60s` *(recomendado)* / `90s`.
- [ ] **Curación en descanso (15s):** `50%` *(recomendado)* o `100%`.
- [ ] **Vida extra en Boxeo Clásico:** `16 corazones` *(recomendado)* o `20 corazones (doble barra)`.

---

## 2. Eventos Festivos, Amigo Secreto y Calendario Anual (12 Meses)

### 2.1 Sistema de "Buzón Postal" + Carta de Fin de Año (31 de Diciembre)

> **Aclaración técnica (Bedrock):** El Scripting API (`@minecraft/server 1.13.0`) no permite escribir texto dinámico dentro de las páginas de un libro `written_book` desde código, y generar un atril automático "dentro de una casa" sin coordenadas exactas podría romper muebles o paredes.

**Solución limpia, segura y reutilizable todo el año:**
1. **Buzón Postal en cada casa (1 clic):** cada jugador coloca un **Atril** o **Barril** en la entrada de su casa y lo registra desde el Reloj (`[Registrar Mi Buzon]`). El script nunca rompe ni altera ningún bloque ajeno.
2. **Carta Interactiva con Resumen del Año (31 Dic):** al tocar el Buzón (o desde el Reloj), se abre una ventana tipo pergamino con un **mensaje conmemorativo + sus estadísticas reales del año** (bloques picados, mobs derrotados, misiones completadas y jefes vencidos).
3. **Recuerdo físico y celebración:** entrega un ítem recuerdo coleccionable con lore del año (ej. *"Recuerdo Villa Esmeralda 2026"*), lanza **fuegos artificiales** sobre su casa y publica el mensaje de Año Nuevo en **Discord**.

### 2.2 Amigo Secreto estilo EliteCraft (14 de Febrero y 24 de Diciembre)

100% automatizable **sin spoilers** (ni siquiera para el Administrador si participa):
1. **Inscripciones:** el Admin abre el evento en el Reloj; todos se apuntan con un clic en `[Amigo Secreto]` y se anuncia en Discord.
2. **Sorteo privado automático:** el script baraja garantizando que **nadie se toque a sí mismo** y no imprime el resultado ni en chat ni en consola.
3. **Consulta secreta + pista de deseos:** cada jugador abre su Reloj y **solo él** ve a quién debe regalar, junto con una pista opcional (ej. *"Me encantan las construcciones con cobre / busco libros"*).
4. **Preparación libre (1–2 semanas):** cada participante construye un escondite, sala secreta o cofre/shulker decorado. Al terminar marca **`[Mi Regalo Esta Listo]`** para mostrar progreso público (`Regalos listos: 5/7`) sin revelar nombres.
5. **Gala de apertura (24 Dic / 14 Feb):** abren los regalos en llamada de Discord; al pulsar `[Revelar Amigo Secreto]`, hay fuegos artificiales, sonido festivo y resumen final en Discord.

### 2.3 Calendario Anual Propuesto (1 Evento por Mes)

| Mes | Evento | Dinámica Principal |
| :--- | :--- | :--- |
| **Enero** | **Gala de Año Nuevo & Apertura** | Carta interactiva anual con estadísticas + recuerdo coleccionable + fuegos artificiales + Copa de Boxeo de Apertura. |
| **Febrero** | **San Valentín / Amigo Secreto (14 Feb)** | Sorteo automático de Amigo Secreto + bono cooperativo (Doble XP/Esmeraldas en grupo) + corazones en el Spawn. |
| **Marzo** | **Feria de Construcción del Reino** | Concurso temático (taberna, puente, estatua o barco) votado en Discord. Premio + título **`[Arquitecto Real]`**. |
| **Abril** | **Semana Santa / Búsqueda de Pascua** | 25–30 huevos/cofres escondidos con pistas. Conteo individual, premios progresivos y título **`[Cazador de Pascua]`**. |
| **Mayo** | **Olimpiadas de Villa Esmeralda** | Fin de semana de mini-juegos sin pérdida de ítems: Boxeo, Carrera de Botes en Hielo, Tiro con Arco y Spleef. |
| **Junio** | **Reto Cooperativo del Reino** | Meta global entre todo el servidor (ej. 3,000 mobs y 3 Withers en 7 días) → desbloquea finde de Doble XP. |
| **Julio** | **Festival de Verano & Torneo de Pesca** | Concurso cronometrado de 20 min en el muelle + carrera de barcas + bono en biomas oceánicos. |
| **Agosto** | **Obra Pública & Cápsula del Tiempo** | Proyecto comunitario (Museo/Sala de la Fama) donde todos guardan 1 objeto y mensaje para abrir en Enero siguiente. |
| **Septiembre** | **Gran Torneo del Coliseo (Boxeo)** | Eliminatorias oficiales en el Ring (Clásico + Peso Pesado) con marcador en vivo y título **`[Campeon de Boxeo]`**. |
| **Octubre** | **Mes del Terror & Halloween (31 Oct)** | Edición especial de **La Niebla** + **Truco o Trato** usando los buzones de cada casa + concurso de casa más terrorífica. |
| **Noviembre** | **Gran Cosecha & Subasta Real** | Bono a granjas/cultivos + subasta en vivo en el Spawn con Esmeraldas (mueve la economía del servidor). |
| **Diciembre** | **Navidad estilo EliteCraft + Nochevieja** | **Calendario de Adviento (1–24 Dic)** diario en el Reloj + **Amigo Secreto (24 Dic)** + **Brindis y Carta Anual (31 Dic)**. |

### 2.4 Orden Recomendado de Implementación

1. **Primero:** Arena de Boxeo (cuando aprueben el premio y tiempos).
2. **Segundo:** Módulo de Eventos Festivos (**Amigo Secreto + Buzón Postal + Adviento / Carta de Fin de Año**) listo para probar en cualquier fecha.
3. **Tercero:** Búsqueda de Huevos de Pascua y Retos Cooperativos Globales.

---

## 3. Sistema de Bromas Legales (Código Prank estilo EliteCraft)

Inspirado en **EliteCraft**: bromas creativas, graciosas y laboriosas que animan el servidor **sin destruir el esfuerzo de nadie ni generar toxicidad**.

### 3.1 Las 5 Reglas de Oro de toda Broma Legal

1. **100% reversible y NO destructiva:** prohibido romper bloques permanentes de una casa o cambiar su estructura base sin restaurar.
2. **Cero robo y cero bajas:** prohibido abrir/llevarse cosas de cofres, matar o mover mascotas, aldeanos de *Trading Halls* o dañar granjas.
3. **Cero peligro mortal o destrucción:** prohibido usar fuego, lava, TNT, Withers, Creepers, agua sobre redstone o trampas que maten al jugador.
4. **Firma obligatoria:** toda broma debe llevar un **cartel visible** que diga **`"PRANK OFICIAL DE [TuNombre]"`** (evita confusiones con griefing y facilita la revancha).
5. **Una broma activa a la vez (sin acoso):** no se puede bromear al mismo jugador 2 veces seguidas hasta que limpie o devuelva la broma. Si algo se rompe por accidente, **el bromista está obligado a repararlo o compensarlo**.

### 3.2 Catálogo de Bromas Aprobadas / Recomendadas

| Broma | En qué consiste | Regla de Seguridad |
| :--- | :--- | :--- |
| **Hojas *Waterlogged*** | Llenar el patio, pasillo o puerta con hojas de árbol inundadas (*waterlogged*) que son fastidiosas de quitar pero inofensivas. | No inundar sistemas de redstone ni hornos/alfombras frágiles. |
| **Foso / Vacío Temporal** | Excavar tierra/piedra alrededor de la base para dejarla "flotando" o rodeada de un foso cómico. | **Obligatorio** guardar los bloques naturales retirados en cofres etiquetados al lado para facilitar la restauración; nunca tocar cimientos ni cofres. |
| **Decoración Temática Reversible** | Cubrir el exterior con lana rosa, calabazas, nieve, andamios, telarañas o carteles graciosos. | Se coloca **encima/alrededor**, nunca reemplazando bloques caros o decorativos originales. |
| **Invasión de Entidades** | Llenar la entrada de gallinas, ovejas teñidas de colores, barcos o puertas de madera. | **Límite estricto anti-lag: máximo 15–20 entidades** en total por broma. |
| **Caja de Regalo / "Oficina de Cobranza"** | Construir un pequeño laberinto de tierra, una tienda absurda o un "impuesto gracioso" (ej. 1 papa) frente a la puerta. | No bloquear el Spawn ni caminos públicos. |

### 3.3 Cómo Interactúa con las Farolas de Alma (Claims 16×16)

- Dentro de una parcela protegida con **Farola de Alma**, el script impide que jugadores fuera de la lista de amigos pongan o rompan bloques.
- Por eso, hoy las bromas se realizan **justo fuera del límite del Claim** (jardín exterior, entrada del camino, alrededor de la base).
- **Idea opcional para votar:** añadir un botón voluntario **`[Modo Prank: Acepto Bromas]`** en el Reloj. Quien lo active permite recibir bromas legales registradas (con aviso en `#log` para seguridad) y quien prefiera jugar tranquilo lo mantiene desactivado.

---

## 4. Auditoría Completa de la Constitución Magna (v43 → Propuesta v44)

Se revisó el PDF completo de la **Constitución Magna v43 (15 páginas)** comparándolo línea por línea con el código actual del servidor en PebbleHost (`VillaEsmeralda_BP`, `VillaEsmeralda_RP`, `VillaEsmeralda_Discord_BP` y `AAL`).

### 4.1 Desfases Técnicos Directos (PDF vs. Mod Real)

| Sección del PDF | Qué dice la v43 | Realidad actual en el servidor | Corrección para v44 |
| :--- | :--- | :--- | :--- |
| **Glosario #3 (`/trust`)** | *"El comando `/trust` no existe; la confianza es solo verbal."* | **Sí existe** gestión real de amigos por parcela desde **Reloj → Parcelas** (`+ Agregar / - Remover Amigo`). | Actualizar el Glosario y diferenciar *Amigo de Parcela* (permiso técnico real) vs. *Acuerdo Verbal*. |
| **Art. 1 (Farolas en esquinas)** | Exige poner Farola de Alma en la fachada **y en cada esquina**. | Cada **Farola de Alma** protege automáticamente un área de **`16×16`** bloques (máx. **12 parcelas** por jugador), con anti-explosiones y anti-cubos/mechero. | Simplificar Art. 1: la farola colocada delimita el centro de la parcela `16×16` (sin exigir esquinas adicionales). |
| **Art. 24 (Tabla de Prisión)** | **Error matemático grave:** Nivel 4 (Diamante + Unb III = 4,683 usos) exige **más del doble** que Nivel 5 (Netherite sin Unb = 2,031 usos). | En el código (`PRISON_CONFIG`), Nivel 4 = `4,683` usos y Nivel 5 = `2,031` usos (y en Minecraft el *Unbreaking III* en herramientas da en promedio **4×** durabilidad, o sea ~6,244 para Diamante y ~8,124 para Netherite). | Corregir la escala para que siempre sea **creciente** (ver tabla propuesta abajo). |
| **Art. 10–13 (Logros, Misiones y Títulos)** | Solo lista 3 misiones diarias (Minería, Caza, Exploración), 27 misiones y prioridad fija automática de títulos. | Ahora existen **4 Misiones Diarias** (incluye Granja), **`[Líder Granjero]`**, **Contratos Semanales Míticos**, **Reliquias Míticas** (con protección anti-yunque) y el **Selector de Títulos manual en el Reloj**. | Actualizar Título V completo y eliminar descripciones obsoletas de prioridad forzada. |
| **Art. 18 (Logs y Auditoría)** | Habla de "Admin Log / menús de consola" en general. | Hoy tenemos **AAL integrado en el Reloj** + **alertas automáticas en tiempo real al canal privado `#log` de Discord** (X-Ray, peligros, prisión, etc.). | Actualizar Art. 18 para reconocer ambos sistemas como prueba digital plena. |
| **Sistemas nuevos ausentes** | No aparecen en la v43. | Están activos o planeados: **Aporte mensual PebbleHost + límite 30 min/día** (`playtime.js`), **La Niebla (3 fases)**, **Gran Festival Doble XP**, **Pre-Generador**, **Arena de Boxeo**, **Eventos Festivos** y **Bromas Legales**. | Añadir nuevos artículos (incluir regla explícita **anti-Pay-to-Win**: aportar para el hosting NO da ventajas in-game ni inmunidad penal). |
| **Limpieza editorial** | Decenas de etiquetas rotas `[cite_start]` y `[cite: 8]` en el PDF. | Ruido visual que dificulta leer. | Generar la v44 limpia, más corta y fácil de consultar. |

#### Corrección propuesta para la Tabla de Prisión (Art. 24)

| Nivel | Gravedad | Pico actual (v43) | Usos aprox. actuales | Propuesta v44 (siempre creciente) |
| :--- | :--- | :--- | :--- | :--- |
| **Nivel 1** | Leve | Hierro + Toque de Seda | 250 | **Piedra** (131) o **Hierro** (250) |
| **Nivel 2** | Moderado | Hierro + Unb III | ~750–1,000 | **Hierro + Unb I/II** (~500–750) |
| **Nivel 3** | Grave | Diamante | 1,561 | **Diamante** (1,561) |
| **Nivel 4** | Muy Grave | Diamante + Unb III *(más duro que N5!)* | ~4,683–6,244 | **Netherite** (2,031) |
| **Nivel 5** | Severo | Netherite *(más fácil que N4!)* | 2,031 | **Diamante + Unb III** (~4,683) |
| **Nivel 6** | Máximo | Netherite + Unb III | ~6,093–8,124 | **Netherite + Unb III** (~6,093) |

*(Nota: se invierte Diamante+Unb III con Netherite para que cada nivel sea estrictamente mayor que el anterior sin cambiar ítems disponibles).*

### 4.2 Los 8 Huecos Legales / Áreas Grises y Cómo Taparlos

1. **Contradicción Art. 1.5 (emboscadas legales) vs. Art. 1.6 (Anti-RDM):**
   - *Riesgo:* alguien mata a traición y alega que era "una emboscada táctica legal".
   - *Solución:* emboscadas, trampas y saqueo **solo son válidos tras un pacto formal de duelo o guerra** escrito en chat o Discord. Sin pacto previo = **RDM ilegal**.
2. **Contradicción Art. 1.2 (propiedad baldía) vs. Art. 21.1 (prohibido robar cofres no protegidos):**
   - *Riesgo:* un jugador roba un cofre sin Farola diciendo que era "propiedad baldía".
   - *Solución:* **robar cofres ajenos está prohibido SIEMPRE**, tengan o no Farola. La falta de Farola solo permite al **Estado** declarar abandono tras **30 días de inactividad + 7 días de aviso público en Discord**.
3. **Acaparamiento de Farolas ("Claim-Blocking"):**
   - *Riesgo:* alguien coloca sus 12 farolas para encerrar al vecino, tomar el Spawn o bloquear el End/Fortalezas.
   - *Solución:* prohibido reclamar a menos de **20 bloques del Spawn**, en **estructuras únicas públicas** (Isla del End, portales públicos, Arena, Tribunal) o a menos de **10 bloques de una parcela ajena** sin permiso. Los OPs pueden retirar farolas abusivas dejando registro en `#log`.
4. **Ausencia de diferencia entre Broma Legal y Griefing:**
   - *Riesgo:* discusiones infinitas sobre si "era solo una broma".
   - *Solución:* incorporar la **Sección 3 (Código de Bromas)**. Sin firma, con robo, con daño o destructiva = **griefing sancionable**.
5. **Bloqueo por Unanimidad 100% (Art. 4.1 y 6.3):**
   - *Riesgo:* un solo jugador ausente o en contra bloquea para siempre mejoras necesarias o parches de bugs.
   - *Solución:* reformas constitucionales por **mayoría calificada (75% de miembros activos)**; leyes ordinarias por **60%**; y **parches técnicos / correcciones de bugs del mod** exentos de votación (con changelog obligatorio en Discord).
6. **Combat Logging y trampa al entrar a Prisión:**
   - *Riesgo:* desconectarse a mitad de un duelo pactado para salvar el loot, o guardar ítems duplicados/ilegales durante los 10s de gracia antes de entrar a la celda.
   - *Solución:* desconectarse en duelo = **derrota automática + entrega del loot o multa**. En casos de hacks/dupes/ítems ilegales, la confiscación ocurre **antes** de activar el margen de 10 segundos.
7. **Compra de indulto por Hacks/Dupes (Art. 22):**
   - *Riesgo:* permitir pagar **21 Lingotes de Netherite** para evitar el baneo de 7 días por hacks o duplicación permite que jugadores ricos "compren impunidad".
   - *Solución:* **eliminar la conversión por Netherite** en casos de Hacks o Dupes. Baneo obligatorio + purga total de lo obtenido ilegalmente.
8. **Límites de entidades y "Pay-to-Win" por Hosting:**
   - *Riesgo:* con la migración a PebbleHost 4GB (más estable) y el nuevo sistema de aporte mensual/30 min, podrían surgir malentendidos sobre ventajas por pagar.
   - *Solución:* dejar por escrito que **aportar para el servidor solo garantiza tiempo ilimitado de conexión**, jamás ventajas in-game, ítems ni inmunidad legal. Además, las bromas con animales/entidades respetan el tope de **máx. 20 entidades**.

### 4.3 "Los 10 Mandamientos de Villa Esmeralda" (Resumen de 1 Minuto)

Pensado para que **nadie tenga excusa de "no lo leí"**. Listo para fijar en `#reglas` de Discord y (si les gusta la idea) agregarlo como botón **`[Reglas Rapidas]`** dentro del **Reloj** del juego:

1. **Protege tu base:** pon una **Farola de Alma** (`16×16`, máx. 12). Gestiona amigos desde el **Reloj → Parcelas**.
2. **No robes ni rompas nada ajeno:** aunque no tenga Farola, robar o vandalizar **siempre es delito**.
3. **PvP solo con acuerdo:** sin pacto previo en chat/Discord no hay emboscadas ni ataques (Anti-RDM). En el Boxeo oficial nadie pierde nada.
4. **Cero hacks, cero dupes, cero excusas:** X-Ray, Fullbright, Reach o duplicar ítems = purga + baneo **sin pagar fianza**.
5. **Aldeanos y mascotas sagrados:** prohibido matar aldeanos de granjas/Trading Halls o mascotas. *(Los Wandering Traders nómadas sí son libres).*
6. **Granjas limpias:** en granjas AFK activa `/tag @s add ignorar_escribano`. Respeta el límite anti-lag.
7. **Cuida el paisaje y el Spawn:** no dejes árboles flotando, tapa los cráteres de creeper cerca de caminos/Spawn y no bloquees pasos públicos con farolas.
8. **Bromas sí, maldad no:** 100% reversibles, cero robo/fuego/TNT, máx. 20 entidades y **siempre con cartel firmado**.
9. **Respeto y fair play en comunidad:** pagar el hosting da acceso 24/7, **cero ventajas in-game ni coronita penal**.
10. **Todo deja rastro:** el servidor registra acciones en **AAL y Discord `#log`**. Si hay problema, se resuelve con pruebas y sin toxicidad.

---

## 5. Checklist de Acuerdos para la Reunión

Cuando lo discutan en Discord, solo anoten sus respuestas y empezamos a programar:

- [ ] **Boxeo:** premio elegido, duración de rounds (`60s`?), curación en descanso (`50%` o `100%`?) y vida en Clásico (`16` o `20` corazones?).
- [ ] **Eventos Festivos:** ¿priorizamos **Amigo Secreto + Buzón Postal + Carta de Fin de Año** después del Boxeo? ¿Algún mes del calendario que quieran cambiar?
- [ ] **Bromas Legales:** ¿aprueban las 5 Reglas de Oro y el catálogo? ¿Quieren el botón opcional **`[Modo Prank]`** en el Reloj?
- [ ] **Constitución v44:** ¿aprueban corregir la **Tabla de Prisión (Nivel 4 ↔ Nivel 5)**, tapar los **8 huecos legales** (sobre todo quitar la fianza por hacks/dupes) y añadir los **10 Mandamientos** como botón **`[Reglas]`** en el Reloj?
