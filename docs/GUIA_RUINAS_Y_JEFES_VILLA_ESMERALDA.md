# Guía Completa: Ruinas de Jefes, Bóveda 3D y Tesorería — Villa Esmeralda

Guía definitiva para construir las **Ruinas del Altar**, orientar **Norte/Sur/Este/Oeste**, configurar la **Bóveda 3D (solo Cofres)**, automatizar la **piedra de la Prisión** y recibir **multas o pagos al Estado**.

---

## 1. Cómo calcular Norte, Sur, Este y Oeste en Minecraft Bedrock

En Bedrock no existe pantalla F3 como en Java, pero se calcula en 2 segundos mirando tus **coordenadas (`X, Y, Z`)** o usando un **Girasol**:

| Dirección | Cómo se mueve tu coordenada | Truco rápido |
| :--- | :--- | :--- |
| **Norte (`N`)** | **`Z` baja** (se hace más negativo o menor) | Mira al frente y camina; si `Z` baja, vas al **Norte** |
| **Sur (`S`)** | **`Z` sube** (se hace más positivo o mayor) | Si `Z` sube, vas al **Sur** |
| **Este (`E`)** | **`X` sube** (se hace más positivo o mayor) | **Hacia donde sale el Sol / mira el Girasol** |
| **Oeste (`O`)** | **`X` baja** (se hace más negativo o menor) | Hacia donde se oculta el Sol |

> **Buenas noticias sobre los 3 Jefes:**
> - En **Nivel 1** y **Nivel 2**, los 4 pedestales llevan el **mismo bloque**, así que el orden N/S/E/O no importa.
> - En **Nivel 3**, el sistema acepta **Diamante en N/S + Oro en E/O** **O** al revés (**Oro en N/S + Diamante en E/O**).

---

## 2. Plano y Tamaño Exacto de las Ruinas del Altar

- **Tamaño mínimo recomendado:** **`30 × 30` bloques** despejados (ideal circular u octogonal de **36 a 40 bloques de diámetro**, radio 18–20 desde el centro).
- **Centro exacto:** **1 bloque de Piedra Imán (`lodestone`)** en `(X, Y, Z)`.
- **4 Pedestales obligatorios:** exactamente a **3 bloques** del `lodestone` hacia **Norte (`Z-3`)**, **Sur (`Z+3`)**, **Este (`X+3`)** y **Oeste (`X-3`)**.
  - El mod acepta el bloque del pedestal **a la misma altura `Y` del `lodestone`** o **1 bloque por encima (`Y+1`)** (por si quieres poner pilares bajos).

```text
               [N]  Z - 3
                P
                .
                .
[O]  X - 3  P . . [L] . . P   X + 3  [E]
                .
                .
                P
               [S]  Z + 3

[L] = Lodestone (Piedra Iman) — Centro del Altar (X, Y, Z)
[P] = Pedestales (3 bloques exactos del centro)
[.] = 2 bloques vacios entre cada pedestal y el centro
```

### ¿Los jefes nos persiguen o se quedan en las ruinas?
- **Sí te persiguen** libremente para pelear **dentro de un radio de `40` bloques** alrededor del `lodestone`.
- Si alguien intenta sacarlos lejos de la arena (**más de `40` bloques**), se **teletransportan de vuelta al centro del Altar** automáticamente.
- **No rompen bloques:** sus ataques usan onda expansiva de **Mazo** (partículas + empuje) sin dañar tus ruinas.
- **Si todos se alejan** más de `60` bloques durante `90 segundos` (o pasan `15 minutos` de batalla), el jefe se retira y queda `1 hora` de espera para reintentar.

### Activación del Altar (1 sola vez — Admin)
1. Coloca el `lodestone` en el centro de tus ruinas.
2. Míralo directamente (máx. `8` bloques).
3. Abre **Reloj -> `[Panel de Administracion]` -> `[Jefes Custom / Altar]` -> `[Fijar Altar (Mirar Lodestone)]`**.

---

## 3. Ceremonias de Invocación y Premios (con Reliquias Míticas)

Los **4 pedestales** y el **Bloque de Netherite del Nivel 3 NO se consumen** (se quedan decorando tus ruinas). Solo se consumen las **Esmeraldas del inventario** + la **llave**.

| Nivel | Jefe | Pedestales (N/S/E/O) | Encima del `lodestone` | Inventario | Llave |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **El Caballero Carmesí** (`600 HP`, 2 fases) | **4 Bloques de Hierro** | **1 Hoja** *(se quema)* | **16 Bl. Esmeralda** | **Mechero** |
| **2** | **El Guardián del Abismo** (`1000 HP`, 2 fases) | **4 Obsidiana Llorosa** | Vacío | **32 Bl. Esmeralda** | **1 Fragmento de Amatista** *(se consume)* |
| **3** | **El Emperador Esmeralda** (`1500 HP`, 3 fases) | **2 Diamante (N/S) + 2 Oro (E/O)** *(o invertido)* | **1 Bl. Netherite** *(NO se consume)* | **64 Bl. Esmeralda** | **Cubo de Agua** *(se absorbe sin mojar)* |

### Tabla Balanceada de Botín y Reliquias Míticas
- **Nivel 1 — El Caballero Carmesí:**
  - *Base (≥ 5% daño):* `16–32` Bl. Esmeralda, `40–80L` XP, `2` Manzanas Doradas, `1` Fragmento Netherite + título `§4[Cazador Carmesi]§r`.
  - *MVP (#1 daño):* **`Espada Mitica Carmesi`** (*Filo V, Aspecto Ígneo II, Botín III, Irromp III, Reparación* + **Fuerza II + Res. Fuego**) + `16` Bl. Esmeralda + `2` Lingotes Netherite.
- **Nivel 2 — El Guardián del Abismo:**
  - *Base (≥ 5% daño):* `24–48` Bl. Esmeralda, `80–140L` XP, `2` Manzanas de Notch, `2` Lingotes Netherite + título `§5[Verdugo del Abismo]§r`.
  - *MVP (#1 daño):* **`Polainas Miticas del Abismo`** (*Prot IV, Sigilo Veloz III, Espinas III, Irromp III, Reparación* + **Vel I + Res I + Inmune a Oscuridad**) + `32` Bl. Esmeralda + `3` Lingotes Netherite.
- **Nivel 3 — El Emperador Esmeralda:**
  - *Base (≥ 5% daño):* `48–96` Bl. Esmeralda, `150–250L` XP, `4` Manzanas de Notch, `4` Lingotes Netherite, `1` Tótem + título `§a[Verdugo Imperial]§r`.
  - *MVP (#1 daño):* **`Mazo Mitico del Emperador`** (*Densidad V, Brecha IV, Irromp III, Reparación* + **Fuerza II + Salto II**) **+** **`Pechera Mitica Imperial`** (*Prot IV, Espinas III, Irromp III, Reparación* + **Res II + Regen I**) + `64` Bl. Esmeralda + `6` Lingotes Netherite.

---

## 4. Cómo configurar y llenar la Bóveda 3D (`Esquina A -> Esquina B`)

*(Importante: sube el nuevo `VillaEsmeralda_BP_Only.zip` y reinicia PebbleHost para ver los botones de Esquina A y B.)*

### Paso a paso
1. Ve a **Reloj -> `[Panel de Administracion]` -> `[Boveda del Ministro]`**.
2. Párate en una **esquina baja** de tu sala de cofres -> pulsa **`[Fijar Esquina A (Aqui)]`**.
3. Párate en la **esquina alta opuesta** -> pulsa **`[Fijar Esquina B (Aqui)]`** (máx. `32 × 16 × 32` bloques).
4. **Solo Cofres (NO barriles):** el Auto-Filtro guarda exclusivamente en **Cofres y Cofres Trampa** dentro de la zona `A -> B` (cualquier barril decorativo queda protegido, pero nunca se llena con loot).
5. Todos los cofres que agregues después dentro de `A -> B` se incluyen automáticamente y quedan blindados solo para Admins.

### Qué muestras dejar dentro de los cofres (1 solo bloque por cofre)

#### A. Los 10 materiales de Encargos Urgentes del Ministro
| Material | ID interno |
| :--- | :--- |
| Bloque de Hierro | `iron_block` |
| Bloque de Cobre | `copper_block` |
| Bloque de Oro | `gold_block` |
| Bloque de Carbón | `coal_block` |
| Bloque de Lapislázuli | `lapis_block` |
| Bloque de Redstone | `redstone_block` |
| Bloque de Heno | `hay_block` |
| Bloque de Cuarzo | `quartz_block` |
| Obsidiana | `obsidian` |
| Tronco de Roble | `oak_log` |

#### B. Piedra de la Prisión (Transferencia Automática)
- Deja cofres con **1 bloque de Piedra (`stone`)** y **1 de Adoquín (`cobblestone`)**.
- Cada vez que un prisionero **termina su condena** (rompe el pico), la piedra y adoquines de los cofres de la Prisión (`1551, 67, -992`) se transfieren **automáticamente** a la Bóveda (y si la Bóveda se llena, el sobrante vuelve seguro a la Prisión).
- También tienes el botón manual **`[Enviar Piedra de Prision a la Boveda]`** en **Panel Admin -> Prisión** y en **Panel Admin -> TP Rápido**.

#### C. Tesorería del Estado (Multas, Fianzas y Donaciones)
- Deja cofres con muestra de: **Bloque de Esmeralda**, **Esmeralda**, **Bloque de Diamante**, **Diamante** y **Lingote de Netherite**.
- Además deja **al menos 2 a 4 cofres vacíos** dentro de `A -> B` como **respaldo** (cualquier ítem sin cofre específico o excedente entra ahí para que nunca se pierda nada).

---

## 5. ¿Dónde pagan los jugadores multas, fianzas o daños al Estado?

**Directo al Ministro del Reino en el Spawn** (NO hace falta que dejen cosas tiradas en cofres):
1. El jugador sostiene en su **mano principal** el material del pago (ej. `Bloques de Esmeralda`).
2. Habla con el **Ministro del Reino** -> pulsa **`[Entregar Pago / Multa al Estado]`**.
3. Elige **Todo**, **1 Stack (64)** o **Cantidad exacta**, y escribe el **motivo** (ej. *"Multa por daños al camino"* o *"Fianza"*).
4. Los materiales se envían **directo a la Bóveda 3D (con Auto-Filtro)**, el jugador recibe un **recibo oficial en el chat** y queda registrado automáticamente en Discord **`#staff-log`**.
