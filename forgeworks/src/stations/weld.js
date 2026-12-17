// placeholder — replaced by the full station implementation
import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
export class WeldStation extends Station {
  constructor(ctx) { super(ctx, { id: 'weld', name: 'Weld', x: STATIONS_X.weld, icon: '🔥' }); }
  enter() { this.ctx.engine.flyTo([this.x, 1.6, 2.4], [this.x, 0.9, 0], 1.2); this.ctx.hud.setPanel('Weld', []); }
}
