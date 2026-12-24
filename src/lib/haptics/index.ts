import { settings } from '$lib/storage/settings.svelte';
import { isNative } from '$lib/capacitor';
import { triggerWebHaptic, webHaptics, HAPTIC_PATTERNS } from './web';
import { triggerNativeHaptic, nativeHaptics } from './native';
import type { HapticSignal, HapticsEngine } from './types';

export type { HapticType, HapticSignal, HapticsEngine } from './types';
export { HAPTIC_PATTERNS, canVibrateWeb, triggerWebHaptic, webHaptics } from './web';
export { triggerNativeHaptic, nativeHaptics } from './native';
export {
	canUseIosSwitchHaptics,
	attachIosOverlay,
	detachIosOverlay,
	setIosHapticsEnabled,
	startIosHaptics,
	hapticOverlay
} from './ios';

/**
 * Единая точка приёма сигнала тактильного отклика.
 * Проверяет пользовательские настройки и направляет вызов в активную среду:
 * нативный плагин NativeHaptics в Capacitor или Web Vibration API в PWA / браузере.
 */
export function triggerHaptic(signal: HapticSignal): boolean {
	if (settings.value.haptics === false) return false;
	return isNative() ? triggerNativeHaptic(signal) : triggerWebHaptic(signal);
}

export function selectionStart(): boolean {
	if (settings.value.haptics === false) return false;
	return isNative() ? nativeHaptics.selectionStart() : webHaptics.selectionStart();
}

export function selectionChanged(): boolean {
	if (settings.value.haptics === false) return false;
	return isNative() ? nativeHaptics.selectionChanged() : webHaptics.selectionChanged();
}

export function selectionEnd(): boolean {
	if (settings.value.haptics === false) return false;
	return isNative() ? nativeHaptics.selectionEnd() : webHaptics.selectionEnd();
}

export function triggerTension(scale = 0.3): boolean {
	if (settings.value.haptics === false) return false;
	return isNative() ? nativeHaptics.tension(scale) : false;
}

export const haptics: HapticsEngine = {
	tick: () => triggerHaptic('tick'),
	soft: () => triggerHaptic('soft'),
	click: () => triggerHaptic('click'),
	like: () => triggerHaptic('like'),
	dislike: () => triggerHaptic('dislike'),
	heavy: () => triggerHaptic('heavy'),
	double: () => triggerHaptic('double'),
	error: () => triggerHaptic('error'),
	tension: (scale) => triggerTension(scale),
	trigger: (signal) => triggerHaptic(signal),
	selectionStart: () => selectionStart(),
	selectionChanged: () => selectionChanged(),
	selectionEnd: () => selectionEnd()
};

export interface TensionController {
	readonly armed: boolean;
	reset: () => void;
	move: (distance: number, threshold: number, canCommit?: boolean) => boolean;
}

/** Как часто обновляется гул натяжения, мс. Сам импульс чуть длиннее (NativeHapticsPlugin), поэтому пауз между ними нет */
const PULL_INTERVAL = 60;

/**
 * Сила гула по доле пути до порога `p`: формула и числа из шторки уведомлений Android 16
 * (AOSP, MagneticNotificationRowManagerImpl). Половина — потому что уведомление до отрыва едет за пальцем вполсилы,
 * степень 1 / 0.89 — поправка на восприятие вибрации. Там, где тянуть некуда, гул вдвое плотнее.
 */
export function pullScale(p: number, canCommit = true): number {
	return Math.min(1, ((canCommit ? 0.2 : 0.4) * (0.5 * Math.max(0, p)) ** 1.27) ** (1 / 0.89));
}

/**
 * Контроллер тактильного натяжения для жестов, как у уведомления в шторке Android 16.
 * До порога `threshold` — непрерывный гул, который плавно крепнет: импульсы идут по времени, а не по пройденным
 * пикселям, иначе палец чувствует ступеньки. На пороге — отсечка `snap`, за ним тишина.
 */
export function createTension(snap: 'click' | 'heavy' | 'tick' | 'soft' = 'click'): TensionController {
	let armed = false;
	let lastTime = -Infinity;

	return {
		get armed() {
			return armed;
		},
		reset() {
			armed = false;
			lastTime = -Infinity;
		},
		move(distance: number, threshold: number, canCommit = true): boolean {
			if (threshold <= 0) return armed;
			const p = Math.max(0, distance) / threshold;
			const now = performance.now();

			if (canCommit && p >= 1 !== armed) {
				armed = !armed;
				lastTime = now;
				if (armed) haptics[snap]();
				else haptics.soft();
			} else if (!armed && p > 0 && now - lastTime >= PULL_INTERVAL) {
				lastTime = now;
				haptics.tension(pullScale(p, canCommit));
			}
			return armed;
		}
	};
}
