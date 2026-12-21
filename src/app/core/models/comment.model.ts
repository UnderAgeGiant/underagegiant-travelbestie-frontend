import { AttractionCategory } from './attraction-category';

export interface Comment {
  id?: string;
  attractionId: string;
  name: string | null;   // null: the author deleted their account
  username?: string | null;
  text: string;
  rating: number;
  color: string;
  date: string;
  createdAt?: string;
}

export interface StepComment {
  id:         string;
  stepKey:    string;
  authorName: string | null;   // null: the author deleted their account
  authorUsername?: string | null;
  text:       string;
  createdAt:  string;
}

export interface StepCommentAddResult {
  comment:      StepComment;
  karmaAwarded: boolean;
}

export interface DayHours { open: string; close: string; }
export type WeekDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type WeeklySchedule = Partial<Record<WeekDay, DayHours | 'closed'>> & { notes?: string };

export interface TicketPrices {
  adult?:    string;
  child?:    string;
  senior?:   string;
  free:      boolean;
  currency?: string;
  notes?:    string;
}

export interface Attraction {
  id:               string;
  name:             string;
  nameEn?:          string;   // English name; falls back to `name` (Spanish) when absent
  nativeName?:      string;   // name in the local language/script, shown as a muted sub-label when it differs from the displayed name
  type:             string;
  category:         AttractionCategory;
  active:           boolean;
  icon:             string;
  bg:               string;
  rating:           number;
  estimatedMinutes: number;
  imageUrl?:        string;
  images?:          string[];  // extra photos, shown as a carousel in AttractionDetailModalComponent (imageUrl is always the cover/first photo)
  description?:     string;   // Spanish (default-locale) description
  descriptionEn?:   string;   // English description; falls back to `description` when absent
  website?:         string | null;
  schedule?:        WeeklySchedule | null;
  ticketUrl?:       string | null;
  ticketPrices?:    TicketPrices | null;
  date?:            string | null;   // dd/mm/yyyy — fixed event date; null for poi/foodie/freetour
  time?:            string | null;   // HH:mm — fixed event start time; null when unknown or non-event
  lat?:             number;    // WGS84, from Wikidata/Wikipedia (city-guide deepening only)
  lng?:             number;
  dayTrip?:         boolean;   // > 25 km from the city centre: an excursion, not a city sight
  sourceUrl?:       string;    // Wikipedia article the description was adapted from (CC BY-SA attribution link)
}
