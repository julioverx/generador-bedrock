# Guía de Ruinas, Altar y Trilogía de Jefes — Villa Esmeralda

Guía completa para construir las **Ruinas del Altar**, configurarlo como Admin, invocar a los **3 Jefes Progresivos** y consultar la tabla balanceada de premios y **Reliquias Míticas**.

---

## 1. Plano de las Ruinas y el Altar

Puedes construir las ruinas donde quieras (en el Overworld, lejos de casas/granjas para que sea una arena épica).

### Medidas recomendadas
- **Arena de combate:** mínimo **`30 × 30` bloques** despejados alrededor del centro (ideal circular u octogonal de **radio 18–20 bloques** con muros bajos o columnas rotas).
- **Centro exacto del Altar:** **1 bloque de Piedra Imán (`lodestone`)** en el suelo o sobre un pequeño escalón.
- **4 Pedestales obligatorios:** exactamente a **3 bloques** del `lodestone` en línea recta hacia **Norte (`Z-3`)**, **Sur (`Z+3`)**, **Este (`X+3`)** y **Oeste (`X-3`)**.
  - El sistema acepta el bloque del pedestal **al ras del suelo (`Y` del lodestone)** o **1 bloque por encima (`Y+1`)**. Así puedes hacer pilares bajos de piedra/deepslate y poner el bloque del ritual arriba.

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
[P] = Pedestales (distancia exacta: 3 bloques del centro)
[.] = 2 bloques vacios entre cada pedestal y el centro
```

### Consejos de construcción y decoración
- **Estética recomendada:** ruinas de *pizarra profunda (deepslate)*, ladrillos musgosos, enredaderas, cadenas colgando, antorchas de alma o faroles de cobre, y un círculo de grietas en el piso.
- **Cero peligro para tu construcción:** los ataques de los 3 jefes **no rompen ningún bloque** (solo ondas expansivas de Mazo con partículas y empuje).
- **Importante con parcelas:** si proteges las ruinas con una **Farola de Alma** (`soul_lantern`), recuerda que las explosiones y robos quedan bloqueados; igual deja **despejado el bloque de arriba del Lodestone (`Y+1`)** para poder poner la Hoja (Nivel 1) o el Bloque de Netherite (Nivel 3).

---

## 2. Cómo activar el Altar (1 sola vez — Admin)

1. Construye las ruinas y coloca el **`lodestone`** en el centro.
2. Acércate y **apunta directamente al `lodestone`** (máximo 8 bloques).
3. Abre tu **Reloj -> `[Panel de Administracion]` -> `[Jefes Custom / Altar]` -> `[Fijar Altar (Mirar Lodestone)]`**.
4. Listo. El Altar queda guardado permanentemente en el servidor (también puedes probar cualquiera de los 3 jefes desde ese mismo menú, reiniciar el cooldown o cancelar un jefe activo).

---

## 3. Ceremonias de Invocación (los 3 Rituales)

**Regla general:** los bloques de los **4 pedestales** y el **Bloque de Netherite del Nivel 3 NO se consumen** (se quedan decorando tus ruinas). Solo se consumen las **Esmeraldas del inventario** + la **llave** del ritual.

| Nivel | Jefe | Pedestales (N/S/E/O) | Encima del `lodestone` | Inventario | Llave de activación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **El Caballero Carmesí** (`wither_skeleton`, **600 HP**) | **4 Bloques de Hierro** | **1 bloque de Hojas** *(se quema)* | **16 Bloques de Esmeralda** *(se consumen)* | Encender la hoja / altar con **Mechero (`flint_and_steel`)** |
| **2** | **El Guardián del Abismo** (`ravager`, **1000 HP**) | **4 Bloques de Obsidiana Llorosa** | Vacío | **32 Bloques de Esmeralda** *(se consumen)* | Tocar el altar con **1 Fragmento de Amatista** *(se consume)* |
| **3** | **El Emperador Esmeralda** (`evoker`, **1500 HP**) | **2 Bloques de Diamante (N/S)** + **2 Bloques de Oro (E/O)** *(o invertido)* | **1 Bloque de Netherite** *(no se consume)* | **64 Bloques de Esmeralda** *(se consumen)* | Tocar el altar / Netherite con **Cubo de Agua** *(se absorbe sin mojar; queda cubo vacío)* |

*(Al activarse ocurre una ceremonia de **5 segundos** con rayos visuales, partículas de tótem y latidos del Warden antes de aparecer el jefe.)*

---

## 4. Tabla Balanceada de Premios y Reliquias Míticas

Todo jugador que haga al menos **5% del daño total** (o mate al jefe en solitario) recibe el **botín base + título permanente**. El jugador **#1 en daño (`MVP`)** recibe además la(s) **Reliquia(s) Mítica(s) Oficiales** (con lore protegido `Reliquia Mitica Oficial - Villa Esmeralda` y poderes pasivos).

### Nivel 1 — El Caballero Carmesí (`600 HP`, 2 Fases)
- **Botín Base (≥ 5% daño):** `16–32` Bloques de Esmeralda (según daño), `40–80L` XP, `2` Manzanas Doradas, `1` Fragmento de Netherite.
- **Título Permanente:** `§4[Cazador Carmesi]§r`
- **Bono MVP (#1 daño):**
  - `+16` Bloques de Esmeralda y `+2` Lingotes de Netherite.
  - **Reliquia Mítica:** **`Espada Mitica Carmesi`** (`minecraft:netherite_sword`)
    - Encantamientos: **Filo V**, **Aspecto Ígneo II**, **Botín III**, **Irrompibilidad III**, **Reparación**.
    - Poder pasivo en mano: **Fuerza II + Resistencia al Fuego**.

### Nivel 2 — El Guardián del Abismo (`1000 HP`, 2 Fases)
- **Botín Base (≥ 5% daño):** `24–48` Bloques de Esmeralda (según daño), `80–140L` XP, `2` Manzanas de Notch, `2` Lingotes de Netherite.
- **Título Permanente:** `§5[Verdugo del Abismo]§r`
- **Bono MVP (#1 daño):**
  - `+32` Bloques de Esmeralda y `+3` Lingotes de Netherite.
  - **Reliquia Mítica:** **`Polainas Miticas del Abismo`** (`minecraft:netherite_leggings`)
    - Encantamientos: **Protección IV**, **Sigilo Veloz III**, **Espinas III**, **Irrompibilidad III**, **Reparación**.
    - Poder pasivo equipadas: **Velocidad I + Resistencia I + Inmunidad a Oscuridad** *(ideal contra La Niebla Fase 3)*.

### Nivel 3 — El Emperador Esmeralda (`1500 HP`, 3 Fases)
- **Botín Base (≥ 5% daño):** `48–96` Bloques de Esmeralda (según daño), `150–250L` XP, `4` Manzanas de Notch, `4` Lingotes de Netherite, `1` Tótem de la Inmortalidad.
- **Título Permanente:** `§a[Verdugo Imperial]§r`
- **Bono MVP (#1 daño):**
  - `+64` Bloques de Esmeralda y `+6` Lingotes de Netherite.
  - **Reliquia Mítica #1:** **`Mazo Mitico del Emperador`** (`minecraft:mace`)
    - Encantamientos: **Densidad V**, **Brecha IV**, **Irrompibilidad III**, **Reparación**.
    - Poder pasivo en mano: **Fuerza II + Salto II** *(combo perfecto con el Mazo)*.
  - **Reliquia Mítica #2:** **`Pechera Mitica Imperial`** (`minecraft:netherite_chestplate`)
    - Encantamientos: **Protección IV**, **Espinas III**, **Irrompibilidad III**, **Reparación**.
    - Poder pasivo equipada: **Resistencia II + Regeneración I**.

---

## 5. Mecánicas y Reglas de Combate

- **Cero destrucción de bloques:** los golpes de onda expansiva usan sonido y partículas de **Mazo** + empuje radial.
- **Progresión en fases:**
  - *Nivel 1 y 2:* entran en **Fase 2** al `50% HP` (invocan refuerzos limitados y pegan más fuerte).
  - *Nivel 3:* **Fase 2** al `66% HP` y **Fase 3** al `33% HP`.
- **Anti-trampa / Anti-lure:** inmunes a caídas, asfixia, lava, fuego y rayos; si alguien los aleja más de `40` bloques del Altar, se teletransportan de regreso al centro.
- **Cooldown global:**
  - **Victoria:** `7 días reales` para que el Altar recargue energía.
  - **Derrota / Retirada** (si nadie queda a menos de `60` bloques durante `90 s` o pasan `15 min`): `1 hora` para reintentar.
- **Transparencia:** el podio completo con el `% de daño` de cada jugador se publica automáticamente en el chat del juego y en Discord **`#anuncios`**.
- **Consulta in-game:** cualquier jugador puede ver la ubicación del Altar, el tiempo restante, los rituales y las recompensas desde **Reloj -> `[Altar de Jefes (Trilogia)]`**.
