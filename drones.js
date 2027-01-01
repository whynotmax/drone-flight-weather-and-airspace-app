// DJI's published specs, read from dji.com in January 2027. g = take-off weight, wind = max wind resistance in m/s,
// cold/hot = operating temperature in °C, high = max take-off altitude in m, highPlus = the same with the heavier Plus battery.
// cls = EU class; '' means DJI lists none. Where DJI gives a range, the cautious end is used (Mini 2 wind: 8.5 to 10.5 m/s).
const d = (id, group, name, g, wind, cold, high, cls, highPlus = 0) => ({ id, group, name, g, wind, cold, hot: 40, high, highPlus, cls });
export const DRONES = [
  d('mini5pro', 'Mini', 'DJI Mini 5 Pro', 249.9, 12, -10, 6000, 'C0', 4500),
  d('mini4pro', 'Mini', 'DJI Mini 4 Pro', 249, 10.7, -10, 4000, 'C0', 3000),
  d('mini3pro', 'Mini', 'DJI Mini 3 Pro', 249, 10.7, -10, 4000, 'C0', 3000),
  d('mini3', 'Mini', 'DJI Mini 3', 248, 10.7, -10, 4000, 'C0', 3000),
  d('mini2se', 'Mini', 'DJI Mini 2 SE', 246, 10.7, 0, 4000, 'C0'),
  d('mini2', 'Mini', 'DJI Mini 2', 249, 8.5, 0, 4000, ''),
  d('litox1', 'Lito', 'DJI Lito X1', 249, 10.7, -10, 4500, 'C0', 3500),
  d('lito1', 'Lito', 'DJI Lito 1', 249, 10.7, 0, 4500, 'C0', 3500),
  d('flip', 'Flip and Neo', 'DJI Flip', 249, 10.7, -10, 3000, 'C0'),
  d('neo2', 'Flip and Neo', 'DJI Neo 2', 160, 10.7, -10, 2000, 'C0'),
  d('neo', 'Flip and Neo', 'DJI Neo', 135, 8, -10, 2000, 'C0'),
  d('air3s', 'Air', 'DJI Air 3S', 724, 12, -10, 6000, 'C1'),
  d('air3', 'Air', 'DJI Air 3', 720, 12, -10, 6000, 'C1'),
  d('air2s', 'Air', 'DJI Air 2S', 595, 10.7, 0, 5000, ''),
  d('mavic4pro', 'Mavic', 'DJI Mavic 4 Pro', 1063, 12, -10, 6000, 'C2'),
  d('mavic3pro', 'Mavic', 'DJI Mavic 3 Pro', 958, 12, -10, 6000, 'C2'),
  d('mavic3classic', 'Mavic', 'DJI Mavic 3 Classic', 895, 12, -10, 6000, 'C1'),
  d('mavic3', 'Mavic', 'DJI Mavic 3', 895, 12, -10, 6000, ''),
  d('avata360', 'Avata', 'DJI Avata 360', 455, 10.7, -10, 4500, 'C1'),
  d('avata2', 'Avata', 'DJI Avata 2', 377, 10.7, -10, 5000, 'C1'),
];
export const findDrone = (id) => DRONES.find((x) => x.id === id) || DRONES.find((x) => x.id === 'mini4pro');
export const isHeavy = (drone, plus) => drone.g >= 250 || !!(plus && drone.highPlus); // 250 g or more in the air
