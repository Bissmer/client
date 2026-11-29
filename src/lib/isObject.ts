/** Объект-словарь: не `null` и не массив. Им проверяют всё, что пришло извне */
export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
