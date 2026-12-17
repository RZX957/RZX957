// placeholder — replaced by the full station implementation
import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
export class FoundryStation extends Station {
  constructor(ctx) { super(ctx, { id: 'foundry', name: 'Foundry', x: STATIONS_X.foundry, icon: '🫗' }); }
  enter() { this.ctx.engine.flyTo([this.x, 1.6, 2.4], [this.x, 0.9, 0], 1.2); this.ctx.hud.setPanel('Foundry', []); }
}
