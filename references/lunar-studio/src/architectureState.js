// 建筑参数状态机：唯一的数据源，所有构件只读取这里的值。
// 变化一律通过补间（tween）平滑插值，禁止瞬间跳变。
import { clamp, easeInOutCubic, lerp } from './utils/noise.js';

export const DEFAULT_EASING = easeInOutCubic;

/**
 * ArchitectureState
 * - values: 当前值（每帧写入 mesh）
 * - tweens: 正在运行的插值任务
 * - 每次 update 后触发 onChange 回调（由 architecture.js 注册）
 */
export class ArchitectureState {
  constructor(schema) {
    this.schema = schema;
    this.values = new Map();
    this.tweens = new Map();
    this.listeners = new Set();
    this.version = 0;

    for (const component of schema.components) {
      for (const [property, def] of Object.entries(component.properties)) {
        this.values.set(this.key(component.id, property), {
          component: component.id,
          property,
          value: def.value,
          initial: def.value,
          min: def.min,
          max: def.max,
          unit: def.unit ?? '',
        });
      }
    }
  }

  key(component, property) {
    return `${component}.${property}`;
  }

  has(component, property) {
    return this.values.has(this.key(component, property));
  }

  definition(component, property) {
    return this.values.get(this.key(component, property));
  }

  get(component, property) {
    const entry = this.values.get(this.key(component, property));
    if (!entry) throw new Error(`未知建筑参数: ${component}.${property}`);
    return entry.value;
  }

  /** 立即赋值（用于初始化 / 重置），不产生动画 */
  setImmediate(component, property, value) {
    const entry = this.values.get(this.key(component, property));
    if (!entry) throw new Error(`未知建筑参数: ${component}.${property}`);
    entry.value = clamp(value, entry.min, entry.max);
    this.tweens.delete(this.key(component, property));
    this.version += 1;
    this.emit();
  }

  /** 平滑过渡到目标值，duration 秒；duration<=0 时立即生效 */
  set(component, property, value, duration = 1.2) {
    const entry = this.values.get(this.key(component, property));
    if (!entry) throw new Error(`未知建筑参数: ${component}.${property}`);
    const target = clamp(value, entry.min, entry.max);
    const k = this.key(component, property);
    if (!(duration > 0)) {
      this.setImmediate(component, property, target);
      return;
    }
    this.tweens.set(k, {
      from: entry.value,
      to: target,
      elapsed: 0,
      duration,
    });
  }

  isAnimating() {
    return this.tweens.size > 0;
  }

  update(dt) {
    if (this.tweens.size === 0) return;
    let changed = false;
    for (const [k, tween] of this.tweens) {
      tween.elapsed += dt;
      const t = clamp(tween.elapsed / tween.duration, 0, 1);
      const entry = this.values.get(k);
      entry.value = lerp(tween.from, tween.to, DEFAULT_EASING(t));
      changed = true;
      if (t >= 1) {
        entry.value = tween.to;
        this.tweens.delete(k);
      }
    }
    if (changed) {
      this.version += 1;
      this.emit();
    }
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn(this);
  }

  snapshot() {
    const out = {};
    for (const [k, entry] of this.values) out[k] = entry.value;
    return out;
  }

  reset(animate = false, duration = 1.0) {
    for (const [k, entry] of this.values) {
      if (animate) {
        this.tweens.set(k, { from: entry.value, to: entry.initial, elapsed: 0, duration });
      } else {
        entry.value = entry.initial;
        this.tweens.delete(k);
      }
    }
    this.version += 1;
    this.emit();
  }
}
