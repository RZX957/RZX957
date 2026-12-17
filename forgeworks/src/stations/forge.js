import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
export class ForgeStation extends Station {
  constructor(ctx) { super(ctx, { id: 'forge', name: 'Forge', x: STATIONS_X.forge, icon: '🔨' }); }
  enter() { this.ctx.engine.flyTo([0, 1.6, 2.4], [0, 0.9, 0], 1.2); this.ctx.hud.setPanel('Forge', []); }
}
