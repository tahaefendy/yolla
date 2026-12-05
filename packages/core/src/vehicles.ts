/** Araç tipleri: tipin izin verdiği en yüksek bagaj kapasitesi ve formda önerilen değer. */
export const VEHICLE_TYPES = {
  motorcycle: { label: 'Motosiklet', maxKg: 15, maxLiters: 60, kg: 10, liters: 40 },
  hatchback: { label: 'Hatchback', maxKg: 60, maxLiters: 400, kg: 30, liters: 200 },
  sedan: { label: 'Sedan', maxKg: 80, maxLiters: 500, kg: 40, liters: 300 },
  suv: { label: 'SUV / arazi aracı', maxKg: 100, maxLiters: 800, kg: 60, liters: 400 },
  van: { label: 'Minivan / panelvan', maxKg: 100, maxLiters: 1000, kg: 100, liters: 800 },
} as const;

export type VehicleType = keyof typeof VEHICLE_TYPES;

export interface Vehicle {
  type: VehicleType;
  /** Sürücünün ayırabildiği en fazla bagaj kapasitesi. */
  capacityKg: number;
  capacityLiters: number;
}
