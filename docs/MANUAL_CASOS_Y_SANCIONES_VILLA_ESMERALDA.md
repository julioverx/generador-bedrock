# Manual Práctico de Casos Reales y Sanciones — Villa Esmeralda

Guía rápida para **Admins / Jueces** sobre **cómo actuar, qué pruebas revisar, qué artículo aplicar y qué botón usar** ante situaciones reales que pueden ocurrir en el servidor.

> **Regla de oro antes de condenar (Art. 1.8 y 19.1):**  
> Revisa primero **Discord `#staff-log`**, **AAL (`Panel Admin -> Auditoría AAL`)** y capturas/videos. **Sin pruebas verificables no se manda a prisión.**

---

## Flujo rápido de 4 pasos en cualquier juicio
1. **Recibir denuncia:** el jugador entra a **Reloj -> `[Comunidad y Leyes]` -> `[Tribunal y Juicios]`** (llega directo a `#staff-log`).
2. **Verificar pruebas:** confirmar logs de AAL / `#staff-log` / video (¿hubo duelo pactado? ¿estaba en parcela? ¿usó comandos?).
3. **Dictar sentencia en Tribunal / Prisión:**
   - **Prisión automática:** **Reloj -> `[Panel de Administracion]` -> `[Prision de la Isla]`** (o `/tag "<jugador>" add preso_nivelX`).
   - **Fianza opcional:** si aplica fianza (ej. NO es hack/dupe/desacato), se fija en **Bloques de Esmeralda**; al pagarla desde **Ministro -> `[Pagar Fianza / Multa de Tribunal]`**, va directo a la Bóveda y se libera solo.
4. **Confirmar reparación / indemnización:** los pagos a la víctima se entregan en Survival; las multas del Estado se pagan en **Ministro -> `[Entregar Pago / Multa al Estado]`** (va a la Bóveda 3D).

---

## 10 Casos Reales de Ejemplo

### Caso 1 — Un jugador mata a otro por la espalda sin duelo pactado (RDM)
- **Situación:** Pedro sigue a Luis y lo mata; Luis pierde sus botas de Netherite. No activaron `[Pactar Duelo PvP]`.
- **Qué revisar:** `#staff-log` muestra alerta `[POSIBLE RDM]`; comprobar que no había pacto activo (`15 min`) ni legítima defensa en video.
- **Artículo:** **Art. 1.5 / 1.6 / 17.3 (RDM)**.
- **Atenuante:** si Pedro devuelve todo al instante, se disculpa y admite el hecho → mantiene devolución e indemnización exacta y el Juez puede bajar la prisión a Nivel 2 solo si la víctima acepta.
- **Sentencia estándar:**
  - Devolver **100%** de las botas/loot perdido (en Survival).
  - Indemnización exacta de **`64` Diamantes** a Luis.
  - **Prisión Nivel 3 (`1,561` usos)**.

### Caso 2 — Un Administrador (OP) mata injustificadamente a un jugador
- **Situación:** Igual al Caso 1, pero el atacante tenía OP.
- **Artículo:** **Art. 5.3 + Art. 17.3 (Agravante por Cargo)**.
- **Sentencia obligatoria:**
  - **`/deop`** inmediato + quitar acceso a Panel Admin y AAL.
  - Restitución **100%** del loot (conseguido en Survival, **prohibido** usar creativo).
  - Indemnización exacta de **`64` Diamantes** a la víctima.
  - **Prisión:**
    - Sin usar comandos/`/tp`: **Nivel 4 (`2,031` usos)** *(atenuable a Nivel 3 si coopera y devuelve todo de inmediato)*.
    - Si usó `/tp`, creativo o comandos OP para atacar: **Nivel 5 (`4,683` usos)** + inhabilitación permanente.

### Caso 3 — Robo de cofres en una base sin Farola de Alma
- **Situación:** La base no tenía Farola (`16x16`), pero estaba anunciada por voz/chat, tenía un cartel con el nombre del dueño o cofres/cama/cultivos ordenados, y un jugador entró y se llevó ítems.
- **Defensa inválida:** *"No tenía Farola, así que es libre."* → **Falso (Art. 1.2).**
- **Qué revisar:** `containerTracker` de AAL en `#staff-log`.
- **Artículo:** **Art. 1.2 / 17.1 (Robo o Hurto)**.
- **Sentencia:**
  - *1ª vez:* devolver **100%** + multa exacta de **`16` Bl. Diamante + `2` Lingotes Netherita** + **Prisión Nivel 2 (`750` usos)**.
  - *Reincidencia:* devolver **100%** + multa exacta de **`32` Bl. Diamante + `6` Lingotes Netherita** + **Prisión Nivel 4 (`2,031` usos)**.

### Caso 4 — Griefing (romper bloques, quemar o inundar casa con Farola)
- **Situación:** Alguien intentó quemar, volar con TNT o romper bloques de una parcela protegida.
- **Artículo:** **Art. 17.4 (Destrucción de Propiedad Protegida)**.
- **Sentencia:** reparación total + multa exacta de **`32` Bl. Diamante + `4` Lingotes Netherita** + **Prisión Nivel 3 (`1,561` usos)**.

### Caso 5 — Broma que se pasó de la raya (sin `Modo Prank`, sin firma o NO reversible)
- **Situación:** Alguien rompió redstone, una decoración compleja, o bromeó con la víctima teniendo `[Modo Prank: OFF]` o sin cartel firmado.
- **Artículo:** **Art. 9 (5 Reglas de Oro)** -> se juzga como **Art. 17.1 (Broma Ilegal / Griefing)**.
- **Sentencia:** limpiar/reparar todo + multa exacta de **`16` Bl. Diamante + `2` Lingotes Netherita** + **Prisión Nivel 2 (`750` usos)**.
- *(Si la víctima sí tenía `Modo Prank: ON`, era **reversible sin gasto mecánico complejo** — ej. relleno simple que se repone sin pensar aunque tome tiempo, guardando lo picado en cofre — `< 20` entidades, cero robo/fuego/TNT y con cartel firmado → **100% legal, sin sanción**.)*

### Caso 6 — Muerte de aldeano de granja vs. Wandering Trader
- **Situación A:** Mató a un aldeano con descuentos en un Trading Hall.
  - **Artículo:** **Art. 7.2 / 17.1**.
  - **Sentencia:** reponer aldeano/equivalente + **`16` Bl. Diamante + `2` Lingotes Netherita** + **Prisión Nivel 2 (`750` usos)**.
- **Situación B:** Mató a un *Wandering Trader* (vendedor ambulante con llamas).
  - **Artículo:** **Art. 19.4**.
  - **Sentencia:** **Absolución automática (100% legal).**

### Caso 7 — Jugador usa X-Ray, Fullbright, Reach o Duplicación de ítems
- **Situación:** Alertas de `xrayTracker` en AAL + minado antinatural en línea recta directo a diamantes/netherite, o duplicación comprobada.
- **Artículo:** **Art. 18.1 / 18.2 (Crímenes Graves)**.
- **OJO al procedimiento (Art. 19.5):**
  1. **Confiscar / `/clear` los ítems ilegales ANTES** de iniciar los `10s` de gracia de prisión (para que no los guarde en un cofre).
  2. **Baneo obligatorio de `7` días** — **sin fianza ni conversión por Netherite**.
  3. Al regresar: **Prisión Nivel 6 (`6,093` usos)** + pérdida permanente de derecho a cargos públicos.
  4. *Reincidencia:* **Baneo permanente**.

### Caso 8 — Desconexión en pleno duelo pactado (*Combat Logging*)
- **Situación:** Activaron `[Pactar Duelo PvP]`, el duelo iba parejo y uno se desconectó para no perder.
- **Artículo:** **Art. 2.4**.
- **Sentencia:** **derrota automática** + obligación de entregar el loot o multa equivalente acordada. *(Si reincide/desacata la entrega -> **Art. 18.4**, baneo `3` días.)*

### Caso 9 — Granja de XP de Silverfish sin `[Modo Granja AFK]` vs. Granja de Hierro
- **Situación A:** Se quedó matando **silverfish con lanza** en la granja de XP subiendo `MobsKilled`/racha sin activar el tag.
  - **Artículo:** **Art. 7.1 / 16.2**.
  - **Sentencia:** resetear racha/ajuste con **Panel Admin -> Ajustar Stats** + multa exacta de **`16` Bl. Diamante** + **Prisión Nivel 2 (`750` usos)**.
- **Situación B:** Solo estaba recogiendo hierro de un cofre (granja de hierro) o drops de un grinder pasivo sin golpear mobs.
  - **Sentencia:** **Sin sanción.** No hace falta activar `[Modo Granja AFK]` si no estás matando mobs activamente.

### Caso 10 — Acusación falsa / "Fue mi hermano menor" / Árboles flotando
- **Si acusa sin pruebas o inventa pruebas falsas:**
  - Sin pruebas: **no se condena** (Art. 19.1).
  - Pruebas sembradas/falsificadas: **Art. 17.5 (Perjurio)** -> **`16` Bl. Diamante + `2` Lingotes Netherita** + **Prisión Nivel 3 (`1,561` usos)**.
- **Si dice "fue mi hermano menor":**
  - **Art. 19.2:** **inadmisible.** Responde la cuenta titular igual.
- **Si deja árboles flotando o cráteres en el camino/Spawn:**
  - **Art. 11:** reparar/limpiar + multa exacta de **`32` Bl. Esmeralda** *(si no coopera -> Prisión Nivel 1, `250` usos)*.

### Caso 11 — Casa "hecha por hacer" o abandonada (Subasta Comunitaria)
- **Situación:** Un jugador levantó una casa vacía sin cama, sin cofres de uso real ni cartel de obra vigente y lleva `15` días reales sin tocarla.
- **Artículo:** **Art. 1.3 (Propiedad en Desuso / Abandono Estatal)**.
- **Procedimiento:**
  1. Avisar por chat/voz/Discord dando **`30` días reales** para que la reclame o retome uso *(prórroga única de `30` días si avisa antes por viaje/estudios)*.
  2. Si no responde, pararse en el centro/entrada de la casa y abrir **Panel Admin -> `[Subasta Comunitaria (Admin)]` -> `[+ Crear Lote / Casa Aqui]`**.
  3. La subasta dura **`1` día real**: los interesados pagan desde **Reloj -> `[Parcelas y Comercio]` -> `[Subasta Comunitaria]`** (el pago queda **retenido en garantía**, permitiendo varios oferentes o editar el precio).
  4. Al cerrar ese mismo día: **`[Adjudicar y Liberar a <Ganador>]`** (`100%` Bóveda + reembolso automático `100%` a los demás) o **`[Cerrar: Demolicion]`** (reembolso `100%` a todos, demolición manual y materiales a la Bóveda).

### Caso 12 — Fallo accidental en granja (lag / escape de silverfish o mobs)
- **Situación:** Un jugador estaba construyendo o cometió un paso errado en una granja y se escaparon silverfish/mobs causando lag, pero avisa, justifica qué pasó y ayuda a limpiarlo.
- **Artículo:** **Art. 7.3 (Excepción por Fallo Accidental)**.
- **Decisión:** **Perdonado (`0` multa, `0` prisión)** si colabora y lo arregla de inmediato.
- **Cuándo sí se sanciona (`Art. 17.2`):** si fue **adrede** (ignorar un límite advertido, ej. poner el doble de soportes sabiéndolo) o se niega a apagar/limpiar el problema → **`16` Bl. Diamante + `4` Lingotes Netherita**.

### Caso 13 — La víctima perdona total o parcialmente al acusado (Perdón de la Víctima)
- **Situación:** La víctima decide retirar todo, o hacer un acuerdo parcial (ej. *"no quiero que me devuelva el loot, pero sí cumple cárcel"*).
- **Artículo:** **Art. 19.6 (Derecho al Perdón Total o Parcial de la Víctima)**.
- **Procedimiento:** **solo la propia víctima** entra a **Reloj -> `[Comunidad y Leyes]` -> `[Tribunal y Juicios]` -> `[Perdonar / Retirar Cargos]`**, elige el caso y marca exactamente qué perdona (**liberar de prisión**, **anular fianza**, **perdonar devolución del loot**, **retirar denuncia**) más una nota opcional. *(Si es parcial, el caso queda abierto con el resto de la condena activa; no aplica a hacks/X-Ray/dupes.)*

---

## Tabla de Consulta Rápida — Niveles de Prisión

| Nivel | Tag | Usos a picar | Casos típicos |
| :--- | :--- | :--- | :--- |
| **Nivel 1** | `preso_nivel1` | **250** (Hierro) | Basura/obstrucción en Spawn, desacato menor |
| **Nivel 2** | `preso_nivel2` | **750** (Hierro Unb III) | Robo 1ª vez, broma ilegal, aldeano doméstico, AFK sin tag |
| **Nivel 3** | `preso_nivel3` | **1,561** (Diamante) | RDM sin agravantes, griefing de parcela, perjurio |
| **Nivel 4** | `preso_nivel4` | **2,031** (Netherite) | RDM agravado (Admin/OP), robo reincidente |
| **Nivel 5** | `preso_nivel5` | **4,683** (Diamante Unb III) | RDM usando comandos/OP, máquinas de lag / sabotaje |
| **Nivel 6** | `preso_nivel6` | **6,093** (Netherite Unb III) | Hacks, X-Ray, Reach, duplicación (tras `7d` baneo) |
