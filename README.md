# 🧉 Gran Negocio Argento

Juego de mesa de compra y venta de empresas argentinas para jugar con amigos en el navegador, cada uno desde su dispositivo (PC, celular o tablet). Se juega por salas: una persona crea la sala y les pasa el link a los demás.

## Cómo se juega

- Cada uno arranca con $1.500 (configurable). Tirás dos dados y avanzás; con **dobles** volvés a tirar, y tres dobles seguidos te mandan al calabozo.
- Al pasar por la **Salida** cobrás $200 de sueldo.
- Si caés en una empresa sin dueño (YPF, Mercado Libre, Arcor, Quilmes, Havanna…) la podés comprar. Si no la querés, **se remata** y todos pueden ofertar.
- Si tiene dueño, pagás alquiler. Con todo el grupo de color el alquiler base se duplica y podés construir **casas** (parejo) y después un **hotel**. El banco tiene 32 casas y 12 hoteles.
- **Transportes** (Trenes Argentinos, Aerolíneas, Flybondi, Andesmar): $25 / $50 / $100 / $200 según cuántos tengas. **Servicios** (Edesur y AySA): 4 o 10 veces los dados.
- **Hipotecas**: te dan la mitad del precio; levantarla cuesta lo mismo + 10%. Las hipotecadas no cobran alquiler.
- **Calabozo**: salís pagando $50, con una carta, o sacando dobles (3 intentos).
- Cartas **¡Qué Suerte!** y **Ronda de Mate**, impuestos (Ganancias, Impuesto PAÍS) y el **Asado del Domingo** (con la regla opcional del pozo).
- **Tratos** entre jugadores en cualquier momento: empresas, plata y cartas de salir del calabozo.
- Si no podés pagar, vendés, hipotecás o **quebrás**. Gana el último que queda, o el más rico si se juega con tiempo límite.

De 2 a 8 jugadores. Opciones de la sala: pozo en el asado, plata inicial, tiempo por jugada y duración de la partida.

## Correr en tu compu

Necesita Node 18 o más nuevo. No tiene dependencias.

```bash
node server.js
```

Abrí `http://localhost:3000`. El servidor también muestra la dirección para jugar desde otros dispositivos de la misma red Wi-Fi. Para usar otro puerto: `PORT=3200 node server.js`.

## Publicarlo en internet (Render)

El archivo `render.yaml` ya está listo: subí el proyecto a GitHub y en Render elegí **New → Blueprint** con ese repositorio. Las salas viven en memoria, así que si el servidor se reinicia, las partidas en curso se pierden.

## Archivos

- `server.js`: servidor HTTP, salas, reglas y turnos (Server-Sent Events + POST).
- `public/data.js`: tablero, empresas, cartas y fichas (lo usan servidor y navegador).
- `public/app.js`, `public/style.css`, `public/index.html`: interfaz y animaciones.

Juego original inspirado en los clásicos juegos de compra de propiedades; nombre, tablero y diseño propios. Las marcas de las empresas pertenecen a sus dueños y se usan solo como nombres de casillas.
