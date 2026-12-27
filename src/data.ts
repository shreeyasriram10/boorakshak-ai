import type { Camp, Station, Team } from './lib/types.js';

export const incidentTypes = ['Landslide', 'Flood', 'Cyclone', 'Earthquake', 'Heavy Rainfall', 'Flash Flood', 'Blocked road'];

const s = (
  id: string, name: string, district: string, region: string, lat: number, lon: number, soil: Station['soil'], vegetation: number,
): Station => ({ id, name, district, region, lat, lon, soil, vegetation, siteAssumed: true, enabled: true });

/**
 * Monitoring points. Coordinates are real towns in landslide-prone hill districts.
 * Weather and soil values come from Open-Meteo at runtime; soil type and vegetation
 * are starting assumptions that a user can correct on the Stations page.
 */
export const defaultStations: Station[] = [
  s('ooty', 'Ooty', 'Nilgiris', 'Nilgiris', 11.4064, 76.6932, 'Laterite', 50),
  s('coonoor', 'Coonoor', 'Nilgiris', 'Nilgiris', 11.353, 76.7959, 'Laterite', 50),
  s('kotagiri', 'Kotagiri', 'Nilgiris', 'Nilgiris', 11.4207, 76.8604, 'Laterite', 50),
  s('gudalur', 'Gudalur', 'Nilgiris', 'Nilgiris', 11.503, 76.4917, 'Laterite', 60),
  s('masinagudi', 'Masinagudi', 'Nilgiris', 'Nilgiris', 11.5717, 76.6453, 'Sandy Loam', 60),
  s('meppadi', 'Meppadi', 'Wayanad', 'Western Ghats', 11.5553, 76.13, 'Laterite', 60),
  s('munnar', 'Munnar', 'Idukki', 'Western Ghats', 10.0889, 77.0595, 'Laterite', 60),
  s('madikeri', 'Madikeri', 'Kodagu', 'Western Ghats', 12.4244, 75.7382, 'Laterite', 60),
  s('shimla', 'Shimla', 'Shimla', 'Himalaya', 31.1048, 77.1734, 'Silt Loam', 50),
  s('joshimath', 'Joshimath', 'Chamoli', 'Himalaya', 30.555, 79.5644, 'Silt Loam', 40),
  s('darjeeling', 'Darjeeling', 'Darjeeling', 'Himalaya', 27.041, 88.2663, 'Silt Loam', 55),
  s('gangtok', 'Gangtok', 'Gangtok', 'Himalaya', 27.3314, 88.6138, 'Silt Loam', 55),
  s('kohima', 'Kohima', 'Kohima', 'North-East', 25.6751, 94.1086, 'Clay', 60),
  s('aizawl', 'Aizawl', 'Aizawl', 'North-East', 23.7271, 92.7176, 'Clay', 60),
];

/** Sample facilities from the original prototype. Shown with a "Sample" label only. */
export const mapLocations = [
  { id: 'zone-2', name: 'Coonoor Relief Camp', type: 'Relief camp', position: [11.3521, 76.7993] as [number, number], status: 'Open' },
  { id: 'zone-3', name: 'Ooty Hospital', type: 'Hospital', position: [11.406, 76.6955] as [number, number], status: 'Available' },
  { id: 'zone-4', name: 'District Control Room', type: 'Rescue centre', position: [11.429, 76.8611] as [number, number], status: 'Active' },
  { id: 'zone-5', name: 'Mudumalai Checkpoint', type: 'Blocked road', position: [11.5757, 76.5676] as [number, number], status: 'Blocked' },
];

export const riskZones = [
  { id: 'overlay-1', name: 'Landslide-prone sector (sample)', path: [[11.37, 76.68], [11.4, 76.76], [11.35, 76.84], [11.29, 76.78]] as [number, number][], color: '#F97316' },
  { id: 'overlay-2', name: 'Flood alert zone (sample)', path: [[11.48, 76.62], [11.54, 76.73], [11.49, 76.81], [11.42, 76.75]] as [number, number][], color: '#EF4444' },
];

export const sampleTeams: Team[] = [
  { id: 't1', team: 'Rapid Response Alpha', location: 'Nilgiris District', status: 'Deployed', personnel: 24, vehicle: '4x4 trucks', equipment: 'Drones, first aid', sample: true },
  { id: 't2', team: 'River Rescue Bravo', location: 'Coonoor Sector', status: 'Standby', personnel: 18, vehicle: 'Boats', equipment: 'Life jackets', sample: true },
  { id: 't3', team: 'Terrain Support Charlie', location: 'Mudumalai', status: 'En route', personnel: 14, vehicle: 'Bulldozers', equipment: 'Excavators', sample: true },
];

export const sampleCamps: Camp[] = [
  { id: 'c1', name: 'Ooty Shelter Camp', capacity: 1000, occupied: 782, food: 'Stocked', medical: 'Operational', water: 'Secure', sample: true },
  { id: 'c2', name: 'Coonoor Relief Camp', capacity: 860, occupied: 614, food: 'Available', medical: 'Operational', water: 'Stable', sample: true },
  { id: 'c3', name: 'Bandipur Transit Camp', capacity: 540, occupied: 406, food: 'Low', medical: 'Needs supplies', water: 'Nominal', sample: true },
];

export const emergencyContacts = [
  { label: 'All emergencies', value: '112' },
  { label: 'Ambulance', value: '108' },
  { label: 'Police', value: '100' },
  { label: 'Fire and rescue', value: '101' },
  { label: 'District disaster control room', value: '1077' },
];
