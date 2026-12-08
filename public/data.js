/* Gran Negocio Argento — datos del tablero (los usa el servidor y el navegador) */
(function (root) {
  'use strict';

  const GROUPS = {
    marron:   { name: 'Golosinas',       color: '#8a5a32', house: 50 },
    celeste:  { name: 'Bebidas',         color: '#6cb4e4', house: 50 },
    rosa:     { name: 'Dulces y lácteos', color: '#d6408f', house: 100 },
    naranja:  { name: 'Comercios',       color: '#f08a24', house: 100 },
    rojo:     { name: 'Alimentos',       color: '#d7263d', house: 150 },
    amarillo: { name: 'Tecnología',      color: '#f2c200', house: 150 },
    verde:    { name: 'Energía e industria', color: '#2e9e5b', house: 200 },
    azul:     { name: 'Gigantes',        color: '#1f3a93', house: 200 },
  };

  const P = (name, group, price, rent, icon, short) => ({ type: 'prop', name, short: short || name, group, price, rent, icon });
  const R = (name, icon, short) => ({ type: 'rail', name, short: short || name, price: 200, icon });
  const U = (name, icon, desc) => ({ type: 'util', name, short: name, price: 150, icon, desc });

  // rent: [sin casas, 1 casa, 2, 3, 4, hotel]
  const BOARD = [
    { type: 'go', name: 'Salida', short: 'Salida', icon: '🏁', desc: 'Cada vez que pasás cobrás $200 de sueldo.' },
    P('Guaymallén', 'marron', 60, [2, 10, 30, 90, 160, 250], '🥮'),
    { type: 'chest', name: 'Ronda de Mate', short: 'Mate', icon: '🧉' },
    P('Jorgito', 'marron', 60, [4, 20, 60, 180, 320, 450], '🍫'),
    { type: 'tax', name: 'Impuesto a las Ganancias', short: 'Ganancias', icon: '🧾', amount: 200 },
    R('Trenes Argentinos', '🚆', 'Trenes Arg.'),
    P('Manaos', 'celeste', 100, [6, 30, 90, 270, 400, 550], '🥤'),
    { type: 'chance', name: '¡Qué Suerte!', short: 'Suerte', icon: '🍀' },
    P('Cunnington', 'celeste', 100, [6, 30, 90, 270, 400, 550], '🫧'),
    P('Quilmes', 'celeste', 120, [8, 40, 100, 300, 450, 600], '🍺'),
    { type: 'jail', name: 'Calabozo', short: 'Calabozo', icon: '🚔', desc: 'Si solo pasás, estás de visita.' },
    P('Havanna', 'rosa', 140, [10, 50, 150, 450, 625, 750], '☕'),
    U('Edesur', '💡', 'Luz'),
    P('La Serenísima', 'rosa', 140, [10, 50, 150, 450, 625, 750], '🥛', 'Serenísima'),
    P('Bagley', 'rosa', 160, [12, 60, 180, 500, 700, 900], '🍪'),
    R('Aerolíneas Argentinas', '✈️', 'Aerolíneas'),
    P('Frávega', 'naranja', 180, [14, 70, 200, 550, 750, 950], '📺'),
    { type: 'chest', name: 'Ronda de Mate', short: 'Mate', icon: '🧉' },
    P('Garbarino', 'naranja', 180, [14, 70, 200, 550, 750, 950], '🔌'),
    P('Coto', 'naranja', 200, [16, 80, 220, 600, 800, 1000], '🛒'),
    { type: 'park', name: 'Asado del Domingo', short: 'Asado', icon: '🥩', desc: 'Descanso. Con la regla del pozo, te llevás todo lo que haya en la parrilla.' },
    P('Molinos', 'rojo', 220, [18, 90, 250, 700, 875, 1050], '🌾'),
    { type: 'chance', name: '¡Qué Suerte!', short: 'Suerte', icon: '🍀' },
    P('Felfort', 'rojo', 220, [18, 90, 250, 700, 875, 1050], '🍭'),
    P('Arcor', 'rojo', 240, [20, 100, 300, 750, 925, 1100], '🍬'),
    R('Flybondi', '🛫'),
    P('Despegar', 'amarillo', 260, [22, 110, 330, 800, 975, 1150], '🧳'),
    P('Ualá', 'amarillo', 260, [22, 110, 330, 800, 975, 1150], '💳'),
    U('AySA', '🚰', 'Agua'),
    P('Globant', 'amarillo', 280, [24, 120, 360, 850, 1025, 1200], '💻'),
    { type: 'gojail', name: '¡Te agarró la cana!', short: '¡La cana!', icon: '👮', desc: 'Vas directo al calabozo, sin pasar por la Salida.' },
    P('Aceitera Gral. Deheza', 'verde', 300, [26, 130, 390, 900, 1100, 1275], '🌻', 'AGD'),
    P('Pampa Energía', 'verde', 300, [26, 130, 390, 900, 1100, 1275], '⚡', 'Pampa'),
    { type: 'chest', name: 'Ronda de Mate', short: 'Mate', icon: '🧉' },
    P('Techint', 'verde', 320, [28, 150, 450, 1000, 1200, 1400], '🏗️'),
    R('Andesmar', '🚌'),
    { type: 'chance', name: '¡Qué Suerte!', short: 'Suerte', icon: '🍀' },
    P('YPF', 'azul', 350, [35, 175, 500, 1100, 1300, 1500], '⛽'),
    { type: 'tax', name: 'Impuesto PAÍS', short: 'Imp. PAÍS', icon: '💸', amount: 100 },
    P('Mercado Libre', 'azul', 400, [50, 200, 600, 1400, 1700, 2000], '📦', 'Mercado Libre'),
  ];
  BOARD.forEach((t, i) => { t.i = i; });

  const RAIL_RENT = [25, 50, 100, 200];
  const JAIL = 10, GOJAIL = 30;
  const GROUP_TILES = {};
  BOARD.forEach(t => { if (t.group) (GROUP_TILES[t.group] = GROUP_TILES[t.group] || []).push(t.i); });

  // Cartas. act: money | goto | back | jail | jailcard | repairs | nearest | each
  const CHANCE = [
    { text: 'Avanzá hasta la Salida y cobrá tu sueldo de $200.', act: 'goto', pos: 0 },
    { text: 'Te invitaron a una reunión en Mercado Libre. Avanzá hasta allá.', act: 'goto', pos: 39 },
    { text: 'Avanzá hasta Arcor. Si pasás por la Salida, cobrás $200.', act: 'goto', pos: 24 },
    { text: 'Te antojaste de un café. Avanzá hasta Havanna. Si pasás por la Salida, cobrás $200.', act: 'goto', pos: 11 },
    { text: 'Avanzá hasta el transporte más cercano. Si tiene dueño, le pagás el doble.', act: 'nearest', kind: 'rail' },
    { text: 'Paro de colectivos: avanzá hasta el transporte más cercano. Si tiene dueño, le pagás el doble.', act: 'nearest', kind: 'rail' },
    { text: 'Avanzá hasta el servicio más cercano. Si tiene dueño, le pagás 10 veces los dados.', act: 'nearest', kind: 'util' },
    { text: 'Tus acciones del Merval subieron. Cobrás $50.', act: 'money', amt: 50 },
    { text: 'Tenés un amigo en la comisaría: salís gratis del calabozo. Guardá esta carta.', act: 'jailcard' },
    { text: 'Te olvidaste la SUBE. Retrocedé 3 casillas.', act: 'back', n: 3 },
    { text: '¡Te agarró la cana! Andá directo al calabozo, sin cobrar en la Salida.', act: 'jail' },
    { text: 'Arreglos generales: pagá $25 por cada casa y $100 por cada hotel.', act: 'repairs', house: 25, hotel: 100 },
    { text: 'Multa por exceso de velocidad en la General Paz. Pagá $15.', act: 'money', amt: -15 },
    { text: 'Te vas de viaje: avanzá hasta Trenes Argentinos. Si pasás por la Salida, cobrás $200.', act: 'goto', pos: 5 },
    { text: 'Te eligieron presidente del consorcio. Pagale $50 a cada jugador.', act: 'each', amt: -50 },
    { text: 'Venció tu plazo fijo. Cobrás $150.', act: 'money', amt: 150 },
  ];

  const CHEST = [
    { text: 'Avanzá hasta la Salida y cobrá $200.', act: 'goto', pos: 0 },
    { text: 'Error del banco a tu favor. Cobrás $200.', act: 'money', amt: 200 },
    { text: 'Consulta en la prepaga. Pagá $50.', act: 'money', amt: -50 },
    { text: 'Vendiste figuritas repetidas del Mundial. Cobrás $50.', act: 'money', amt: 50 },
    { text: 'Tu tía conoce al comisario: salís gratis del calabozo. Guardá esta carta.', act: 'jailcard' },
    { text: 'Te pescaron colándote en el subte. Andá directo al calabozo.', act: 'jail' },
    { text: 'Fin de semana largo con aguinaldo. Cobrás $100.', act: 'money', amt: 100 },
    { text: 'ARCA te devuelve retenciones. Cobrás $20.', act: 'money', amt: 20 },
    { text: '¡Es tu cumple! Cada jugador te regala $10.', act: 'each', amt: 10 },
    { text: 'Cobrás el seguro de vida. Cobrás $100.', act: 'money', amt: 100 },
    { text: 'Se rompió el auto y lo llevaste al taller. Pagá $100.', act: 'money', amt: -100 },
    { text: 'Cuota del colegio. Pagá $50.', act: 'money', amt: -50 },
    { text: 'Hiciste una changa de fin de semana. Cobrás $25.', act: 'money', amt: 25 },
    { text: 'Arreglos en la vereda: pagá $40 por cada casa y $115 por cada hotel.', act: 'repairs', house: 40, hotel: 115 },
    { text: 'Ganaste el Prode de la oficina. Cobrás $10.', act: 'money', amt: 10 },
    { text: 'Te dejó una herencia la abuela. Cobrás $100.', act: 'money', amt: 100 },
  ];

  const TOKENS = [
    { id: 'mate', icon: '🧉', name: 'Mate' },
    { id: 'pelota', icon: '⚽', name: 'Pelota' },
    { id: 'empanada', icon: '🥟', name: 'Empanada' },
    { id: 'vaca', icon: '🐄', name: 'Vaca' },
    { id: 'pinguino', icon: '🐧', name: 'Pingüino' },
    { id: 'choripan', icon: '🌭', name: 'Choripán' },
    { id: 'tango', icon: '💃', name: 'Tango' },
    { id: 'gaucho', icon: '🤠', name: 'Gaucho' },
  ];
  const COLORS = ['#e63946', '#2a9df4', '#2eb872', '#f4a100', '#9b5de5', '#ff6fb5', '#00b8a9', '#8d6e63'];

  const api = { GROUPS, BOARD, RAIL_RENT, JAIL, GOJAIL, GROUP_TILES, CHANCE, CHEST, TOKENS, COLORS, START_CASH: 1500, SALARY: 200, BAIL: 50 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GN = api;
})(typeof window !== 'undefined' ? window : globalThis);
