// Cebuano and Filipino names with honorifics (Ate, Kuya, Manang, Nong, Nang...).
export const FIRST_NAMES = [
  'Joy', 'Bebot', 'Inday', 'Dodong', 'Nonoy', 'Nene', 'Toto', 'Lito', 'Bong', 'Weng',
  'Marites', 'Jun-Jun', 'Ramil', 'Cherry', 'Lorna', 'Ronnie', 'Ely', 'Amparo', 'Teodoro', 'Pilar',
  'Gloria', 'Rosario', 'Dindo', 'Jhun', 'Mylene', 'Rowena', 'Rey', 'Edgar', 'Fe', 'Luz',
  'Mila', 'Nestor', 'Ofelia', 'Perla', 'Quirino', 'Rodel', 'Susing', 'Tessie', 'Ursula', 'Virgie',
  'Wilma', 'Yoyong', 'Zaldy', 'Ambo', 'Berting', 'Caloy', 'Daisy', 'Elmer', 'Flor', 'Gerry',
  'Honey', 'Iking', 'Jocelyn', 'Kiko', 'Lenlen', 'Mario', 'Nida', 'Oscar', 'Precy', 'Rudy',
  'Siony', 'Tonyo', 'Undoy', 'Vilma', 'Jessa', 'Kyle', 'Princess', 'Jhay-ar', 'Angel', 'Mark',
];

export const TITLES_F = ['Ate', 'Manang', 'Nang', 'Inday', 'Lola', 'Tita', ''];
export const TITLES_M = ['Kuya', 'Manong', 'Nong', 'Dong', 'Lolo', 'Tito', ''];

const FEMININE = new Set([
  'Joy', 'Inday', 'Nene', 'Weng', 'Marites', 'Cherry', 'Lorna', 'Amparo', 'Pilar', 'Gloria', 'Rosario', 'Mylene',
  'Rowena', 'Fe', 'Luz', 'Mila', 'Ofelia', 'Perla', 'Susing', 'Tessie', 'Ursula', 'Virgie', 'Wilma', 'Daisy',
  'Flor', 'Honey', 'Jocelyn', 'Lenlen', 'Nida', 'Precy', 'Siony', 'Vilma', 'Jessa', 'Princess', 'Angel', 'Bebot',
]);

export function isFeminine(first: string): boolean {
  return FEMININE.has(first);
}

export const VENDOR_NAMES = ['Manang Nita', 'Nong Pido', 'Ate Lorna', 'Kuya Boy', 'Nang Celing', 'Dodong Ramos'];
