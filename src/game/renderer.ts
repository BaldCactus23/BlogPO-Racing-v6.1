import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { makeCoast, locate } from './coast.js';
import { QUALITY } from './config';
import type { Gift, RaceState, Racer, RenderQuality, TrafficCar, TrafficModel } from './types';

interface VehicleView {
  root: T.Group;
  wheels: T.Object3D[];
  body: T.Object3D | null;
  brake: T.MeshStandardMaterial[];
  shield: T.Mesh;
  trails: T.Group;
  indicators: T.MeshStandardMaterial[];
  signals: T.ShaderMaterial | null;
}

const PAINT: Record<string, number> = { rose: 0xd80354, gold: 0xd9a91f, mint: 0x73d7b0, lilac: 0xb69ae8, sky: 0x55bce8 };
const lerp = T.MathUtils.lerp;

export class RaceRenderer {
  readonly renderer: T.WebGLRenderer;
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(65, 1, .15, 660);
  private readonly syncCoast: (camera: T.PerspectiveCamera, s: number, time: number) => void;
  private readonly vehicles = new Map<string, VehicleView>();
  private readonly racerTemplates = new Map<string, T.Group>();
  private readonly trafficTemplates = new Map<TrafficModel, T.Group>();
  private giftView: T.Group;
  private magnetLine!: T.Line;
  private lastFrame = performance.now();
  private frames = 0;
  private fps = 0;
  private fpsTime = performance.now();
  private disposed = false;

  static async create(canvas: HTMLCanvasElement, privateQuality: RenderQuality): Promise<RaceRenderer> {
    const result = new RaceRenderer(canvas, privateQuality);
    await result.load();
    return result;
  }

  private constructor(private readonly canvas: HTMLCanvasElement, private readonly quality: RenderQuality) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: quality === 1, powerPreference: 'high-performance' });
    // Baked/contact shadows keep the mobile pass single-rendered; no second scene traversal.
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = .9;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    const generator = new T.PMREMGenerator(this.renderer);
    const environment = document.createElement('canvas'); environment.width = 512; environment.height = 256;
    const context = environment.getContext('2d')!;
    const gradient = context.createLinearGradient(0, 0, 0, 256);
    const stops: Array<[number, string]> = [[0, '#739cef'], [.26, '#acdfff'], [.43, '#fffbde'], [.49, '#a5c5da'], [.52, '#3b4866'], [.67, '#625968'], [1, '#292735']];
    stops.forEach(([at, color]) => gradient.addColorStop(at, color));
    context.fillStyle = gradient; context.fillRect(0, 0, 512, 256);
    const studio = new T.CanvasTexture(environment); studio.colorSpace = T.SRGBColorSpace; studio.mapping = T.EquirectangularReflectionMapping;
    this.scene.environment = generator.fromEquirectangular(studio).texture;
    this.scene.environmentIntensity = .72;
    studio.dispose(); generator.dispose();
    this.syncCoast = makeCoast(this.scene, this.renderer);
    this.giftView = this.makeGift(); this.scene.add(this.giftView); this.giftView.visible = false;
    const magnetGeometry = new T.BufferGeometry();
    magnetGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
    this.magnetLine = new T.Line(magnetGeometry, new T.LineBasicMaterial({ color: 0x72eaff, transparent: true, opacity: .78, depthWrite: false }));
    this.magnetLine.frustumCulled = false; this.magnetLine.visible = false; this.scene.add(this.magnetLine);
    this.resize();
  }

  private async load(): Promise<void> {
    const loader = new GLTFLoader();
    const racers = ['rose', 'gold', 'mint', 'lilac', 'sky'];
    const traffic: TrafficModel[] = ['compact', 'taxi', 'wagon', 'minibus', 'delivery', 'icecream'];
    await Promise.all([
      ...racers.map(async id => this.racerTemplates.set(id, (await loader.loadAsync(`models/${id}.glb`)).scene)),
      ...traffic.map(async id => this.trafficTemplates.set(id, (await loader.loadAsync(`models/${id}.glb`)).scene)),
    ]);
  }

  private prepareRose(car: Racer): VehicleView {
    const root = this.racerTemplates.get(car.id)!.clone(true) as T.Group;
    root.name = `racer-${car.id}`;
    const wheels: T.Object3D[] = [], brake: T.MeshStandardMaterial[] = [];
    let body: T.Object3D | null = null;
    root.traverse(object => {
      if (!(object instanceof T.Mesh) && object.name.toLowerCase().includes('wheel')) wheels.push(object);
      if (object.name === 'Demo_Shell') body = object;
      if (!(object instanceof T.Mesh)) return;
      object.castShadow = false; object.receiveShadow = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const cloned = materials.map(source => {
        const material = source.clone() as T.MeshStandardMaterial;
        material.side = T.DoubleSide;
        if (material.name.toLowerCase().includes('raspberry')) {
          material.color.set(PAINT[car.id]); material.metalness = .4; material.roughness = .25;
          if ('clearcoat' in material) (material as T.MeshPhysicalMaterial).clearcoat = .72;
        }
        if (material.name.toLowerCase().includes('sapphire')) {
          material.color.set(0x13254c); material.metalness = .18; material.roughness = .25;
        }
        if (material.name.toLowerCase().includes('heart luminous') || material.name.toLowerCase().includes('rear red')) {
          material.emissive.set(0xff2838); material.emissiveIntensity = 1.8; brake.push(material);
        }
        if (car.id === 'rose' && material.name.toLowerCase().includes('gold')) { material.color.set(0xf3bd48); material.metalness = .72; material.roughness = .24; }
        return material;
      });
      object.material = Array.isArray(object.material) ? cloned : cloned[0];
    });
    root.add(this.makeContactShadow(car.width, car.length));
    const shield = this.makeShield(); root.add(shield);
    const trails = this.makeTrails(); root.add(trails);
    const signals = brake.length ? null : this.makeSignals(root, car.width, .76, .045);
    const view = { root, wheels, body, brake, shield, trails, indicators: [], signals };
    this.scene.add(root); this.vehicles.set(car.id, view);
    return view;
  }

  private makeContactShadow(width: number, length: number, centered = false): T.Mesh {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!;
    const gradient = context.createRadialGradient(32, 32, 4, 32, 32, 31);
    gradient.addColorStop(0, 'rgba(12,20,30,.48)'); gradient.addColorStop(.65, 'rgba(12,20,30,.25)'); gradient.addColorStop(1, 'rgba(12,20,30,0)');
    context.fillStyle = gradient; context.fillRect(0, 0, 64, 64);
    const shadow = new T.Mesh(new T.PlaneGeometry(width * 1.35, length * 1.18), new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, .025, centered ? 0 : -length * .45); return shadow;
  }

  private makeShield(): T.Mesh {
    const material = new T.MeshPhysicalMaterial({
      color: 0x6eeaff, emissive: 0x1a8ca8, emissiveIntensity: .35, transparent: true,
      opacity: .18, roughness: .12, metalness: .05, depthWrite: false, side: T.DoubleSide,
    });
    const sphere = new T.Mesh(new T.SphereGeometry(2.25, 24, 16), material);
    sphere.position.set(0, .85, -1.2); sphere.scale.set(1, .72, 1.35); sphere.visible = false;
    return sphere;
  }

  private makeTrails(): T.Group {
    const group = new T.Group();
    const material = new T.MeshBasicMaterial({ color: 0x66dcff, transparent: true, opacity: .52, depthWrite: false, blending: T.AdditiveBlending });
    for (const side of [-1, 1]) {
      const trail = new T.Mesh(new T.PlaneGeometry(.13, 3.2), material);
      trail.rotation.x = -Math.PI / 2; trail.position.set(side * .6, .09, 2.05); group.add(trail);
    }
    group.visible = false; return group;
  }

  private makeSignals(root: T.Group, width: number, y: number, z: number): T.ShaderMaterial {
    const material = new T.ShaderMaterial({
      uniforms: { brake: { value: 0 }, indicator: { value: 0 } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 vUv; uniform float brake; uniform float indicator;
       void main(){
        float rear=max(1.-smoothstep(.12,.15,length((vUv-vec2(.27,.5))*vec2(1.,1.7))),1.-smoothstep(.12,.15,length((vUv-vec2(.73,.5))*vec2(1.,1.7))));
        float turn=max(1.-smoothstep(.07,.10,length((vUv-vec2(.07,.5))*vec2(1.,1.7))),1.-smoothstep(.07,.10,length((vUv-vec2(.93,.5))*vec2(1.,1.7))))*indicator;
        float alpha=max(rear*(.68+brake*.32),turn);
        if(alpha<.02)discard;
        vec3 colour=mix(vec3(1.,.025,.015)*(1.+brake*1.8),vec3(1.,.48,.015)*2.2,step(.01,turn));
        gl_FragColor=vec4(colour,alpha);
        #include <colorspace_fragment>
       }`,
    });
    const lamps = new T.Mesh(new T.PlaneGeometry(width * .92, .28), material);
    lamps.position.set(0, y, z); root.add(lamps); return material;
  }

  private makeTraffic(car: TrafficCar): VehicleView {
    const root = this.trafficTemplates.get(car.model)!.clone(true) as T.Group; root.name = car.id;
    const wheels: T.Object3D[] = [], brake: T.MeshStandardMaterial[] = [], indicators: T.MeshStandardMaterial[] = [];
    let body: T.Object3D | null = null;
    root.traverse(object => {
      if (!(object instanceof T.Mesh) && object.name.toLowerCase().includes('wheel')) wheels.push(object);
      if (object.name === 'Demo_Shell') body = object;
      if (!(object instanceof T.Mesh)) return;
      object.castShadow = false; object.receiveShadow = true;
      const materials = (Array.isArray(object.material) ? object.material : [object.material]).map(source => {
        const material = source.clone() as T.MeshStandardMaterial; material.side = T.DoubleSide;
        const name = material.name.toLowerCase();
        if (name.includes('rear red')) { material.emissive.set(0xe3263f); material.emissiveIntensity = .8; brake.push(material); }
        if (name.includes('amber')) { material.emissive.set(0xff7b00); material.emissiveIntensity = .05; indicators.push(material); }
        return material;
      });
      object.material = Array.isArray(object.material) ? materials : materials[0];
    });
    root.add(this.makeContactShadow(car.width, car.length, true));
    const shield = this.makeShield(); root.add(shield);
    const trails = this.makeTrails(); root.add(trails);
    const signals = this.makeSignals(root, car.width, .72, car.length * .5 + .045);
    const view = { root, wheels, body, brake, shield, trails, indicators, signals };
    this.scene.add(root); this.vehicles.set(car.id, view);
    return view;
  }

  private makeGift(): T.Group {
    const root = new T.Group();
    const cream = new T.MeshPhysicalMaterial({ color: 0xfff0c9, roughness: .28, clearcoat: .5 });
    const gold = new T.MeshStandardMaterial({ color: 0xd9a72f, metalness: .72, roughness: .28 });
    const ribbon = new T.MeshStandardMaterial({ color: 0xa77ce2, roughness: .5 });
    const body = new T.Mesh(new RoundedBoxGeometry(1.1, .72, 1.1, 3, .09), cream); body.position.y = .4; body.castShadow = true; root.add(body);
    const lid = new T.Mesh(new RoundedBoxGeometry(1.17, .19, 1.17, 3, .06), cream); lid.position.y = .83; lid.castShadow = true; root.add(lid);
    for (const axis of [0, Math.PI / 2]) {
      const band = new T.Mesh(new T.BoxGeometry(.16, .035, 1.19), ribbon); band.position.y = .94; band.rotation.y = axis; root.add(band);
    }
    const rim = new T.Mesh(new T.BoxGeometry(1.18, .06, 1.18), gold); rim.position.y = .72; root.add(rim);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#23314d'; context.fillRect(0, 0, 128, 128);
    context.fillStyle = '#fff4c9'; context.font = 'bold 96px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText('?', 64, 66);
    const texture = new T.CanvasTexture(canvas); texture.colorSpace = T.SRGBColorSpace;
    const question = new T.Mesh(new T.PlaneGeometry(.56, .56), new T.MeshBasicMaterial({ map: texture }));
    question.position.set(0, .43, .558); root.add(question);
    const top = question.clone(); top.position.set(0, .946, 0); top.rotation.x = -Math.PI / 2; root.add(top);
    return root;
  }

  private syncRacer(car: Racer, alpha: number): void {
    const view = this.vehicles.get(car.id) ?? this.prepareRose(car);
    const s = lerp(car.previousS, car.s, alpha), x = lerp(car.previousX, car.x, alpha);
    const { p, a } = locate(s - 3.24, x);
    view.root.position.copy(p); view.root.rotation.y = a + car.yawOffset;
    if (view.body) { view.body.rotation.z = car.roll; view.body.rotation.x = car.pitch; }
    for (const wheel of view.wheels) {
      wheel.rotation.order = 'YXZ'; wheel.rotation.x = -car.wheelSpin;
      wheel.rotation.y = wheel.name.includes('Front') ? car.wheelTurn : 0;
    }
    for (const material of view.brake) material.emissiveIntensity = car.brakeLights ? 5 : 1.8;
    view.shield.visible = car.shield > 0;
    view.shield.rotation.y += .025;
    view.trails.visible = car.turbo > 0 || car.boost > 0;
    if (view.signals) view.signals.uniforms.brake.value = car.brakeLights ? 1 : 0;
  }

  private syncTraffic(car: TrafficCar, alpha: number): void {
    const view = this.vehicles.get(car.id) ?? this.makeTraffic(car);
    const s = lerp(car.previousS, car.s, alpha), x = lerp(car.previousX, car.x, alpha);
    const { p, a } = locate(s, x);
    view.root.position.copy(p); view.root.rotation.y = a - Math.atan2(car.vx, Math.max(6, car.speed));
    for (const wheel of view.wheels) { wheel.rotation.order = 'YXZ'; wheel.rotation.x = -car.wheelSpin; }
    for (const material of view.indicators) material.emissiveIntensity = car.indicator > 0 && Math.floor(car.indicator * 8) % 2 ? 4 : .05;
    if (view.signals) view.signals.uniforms.indicator.value = car.indicator > 0 && Math.floor(car.indicator * 8) % 2 ? 1 : 0;
  }

  private syncMagnet(state: RaceState): void {
    const action = state.magnets.find(item => item.phase !== 'done');
    const owner = action && state.racers.find(car => car.id === action.owner);
    const traffic = action && state.traffic.find(car => car.id === action.trafficId);
    this.magnetLine.visible = Boolean(owner && traffic);
    if (!owner || !traffic) return;
    const from = locate(owner.s - 3.24, owner.x, 1.1).p;
    const to = locate(traffic.s, traffic.x, 1.15).p;
    const attribute = this.magnetLine.geometry.getAttribute('position') as T.BufferAttribute;
    attribute.setXYZ(0, from.x, from.y, from.z); attribute.setXYZ(1, to.x, to.y, to.z);
    attribute.needsUpdate = true;
  }

  render(state: RaceState, alpha: number): void {
    if (this.disposed) return;
    for (const car of state.racers) this.syncRacer(car, alpha);
    for (const car of state.traffic) this.syncTraffic(car, alpha);
    this.syncMagnet(state);
    const player = state.racers.find(car => car.id === 'rose')!;
    const s = lerp(player.previousS, player.s, alpha), offset = lerp(player.previousX, player.x, alpha);
    const visible = state.gifts.filter(gift => !gift.claimedBy && gift.s >= s - 5 && gift.s <= s + 120).sort((a, b) => a.s - b.s)[0];
    this.syncGift(visible ?? null, state.time);
    const { p, a } = locate(s - 3.24, offset);
    const back = new T.Vector3(0, 0, 1).applyAxisAngle(new T.Vector3(0, 1, 0), a);
    const bump = player.speed / 35;
    this.camera.position.copy(p).addScaledVector(back, 7.7 + .45 * bump);
    this.camera.position.x -= offset * .18 * Math.cos(a);
    this.camera.position.z += offset * .18 * Math.sin(a);
    this.camera.position.y = 4.15;
    this.camera.lookAt(locate(s + 13, offset * .8, .1).p);
    this.camera.fov = T.MathUtils.clamp(2 * Math.atan(.31 / this.camera.aspect) * 180 / Math.PI, 59, 75) + bump * 2 + (player.turbo > 0 ? 1.8 : 0);
    this.camera.updateProjectionMatrix();
    this.syncCoast(this.camera, s, state.time);
    this.renderer.render(this.scene, this.camera);
    this.measure();
  }

  private syncGift(gift: Gift | null, time: number): void {
    this.giftView.visible = Boolean(gift);
    if (!gift) return;
    const { p, a } = locate(gift.s, gift.x, .02 + Math.sin(time * 3) * .06);
    this.giftView.position.copy(p); this.giftView.rotation.y = a;
    this.giftView.rotation.z = Math.sin(time * 2.1) * .035;
  }

  private measure(): void {
    this.frames++;
    const now = performance.now();
    if (now - this.fpsTime >= 1000) {
      this.fps = this.frames * 1000 / (now - this.fpsTime);
      this.frames = 0; this.fpsTime = now;
    }
    this.lastFrame = now;
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    const width = parent?.clientWidth || window.innerWidth, height = parent?.clientHeight || window.innerHeight;
    const cap = this.quality === 1 ? QUALITY.MAX_DPR_HIGH : QUALITY.MAX_DPR_LOW;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap) * this.quality);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  performance() {
    const gl = this.renderer.getContext();
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      fps: this.fps, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures,
      renderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : 'masked',
      pixelRatio: this.renderer.getPixelRatio(), quality: this.quality,
    };
  }

  inventory() {
    const rows: Array<{ name: string; triangles: number; instances: number }> = [];
    this.scene.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      const instances = object instanceof T.InstancedMesh ? object.count : 1;
      const triangles = (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3 * instances;
      rows.push({ name: object.name || object.parent?.name || object.type, triangles, instances });
    });
    return rows.sort((a, b) => b.triangles - a.triangles);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>(), textures = new Set<T.Texture>();
    this.scene.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value);
      }
    });
    geometries.forEach(item => item.dispose()); materials.forEach(item => item.dispose()); textures.forEach(item => item.dispose());
    this.scene.environment?.dispose(); this.renderer.dispose();
    this.vehicles.clear();
  }
}
