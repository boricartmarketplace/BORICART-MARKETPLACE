export const FREE_DELIVERY_THRESHOLD = 25000;
export const STANDARD_SINGLE_DELIVERY_FEE = 5000;

export const NIGERIAN_STATES: string[] = [
  'Abia',
  'Adamawa',
  'Akwa Ibom',
  'Anambra',
  'Bauchi',
  'Bayelsa',
  'Benue',
  'Borno',
  'Cross River',
  'Delta',
  'Ebonyi',
  'Edo',
  'Ekiti',
  'Enugu',
  'FCT - Abuja',
  'Gombe',
  'Imo',
  'Jigawa',
  'Kaduna',
  'Kano',
  'Katsina',
  'Kebbi',
  'Kogi',
  'Kwara',
  'Lagos',
  'Nasarawa',
  'Niger',
  'Ogun',
  'Ondo',
  'Osun',
  'Oyo',
  'Plateau',
  'Rivers',
  'Sokoto',
  'Taraba',
  'Yobe',
  'Zamfara',
];

// Flat ₦5,000 standard Single Offer delivery rate across all 36 states & FCT - Abuja
export const DEFAULT_STATE_DELIVERY_FEES: Record<string, number> = NIGERIAN_STATES.reduce(
  (acc, stateName) => {
    acc[stateName] = STANDARD_SINGLE_DELIVERY_FEE;
    return acc;
  },
  {} as Record<string, number>
);
