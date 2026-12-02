import { PlannedAttraction, TripStop } from '../models/trip.model';

// Display-only ordering for read-only itinerary views (shared plan, AI results):
// selectedAttractions is stored in insertion order, not date order. Sorts a copy by
// date (falling back to the stop's checkIn) then startTime; never mutates the stop.
export function sortPlannedByDate(stop: TripStop): PlannedAttraction[] {
  return [...stop.selectedAttractions].sort((a, b) => {
    const dateA = a.date || stop.checkIn;
    const dateB = b.date || stop.checkIn;
    if (dateA !== dateB) {
      const [da, ma, ya] = dateA.split('/').map(Number);
      const [db, mb, yb] = dateB.split('/').map(Number);
      return new Date(ya, ma - 1, da).getTime() - new Date(yb, mb - 1, db).getTime();
    }
    return (a.startTime || '').localeCompare(b.startTime || '');
  });
}
