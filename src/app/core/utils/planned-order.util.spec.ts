import { sortPlannedByDate } from './planned-order.util';
import { TripStop } from '../models/trip.model';

describe('sortPlannedByDate', () => {
  it('orders by date then start time without mutating', () => {
    const atts = [
      { entryId: 'a', attractionId: 'x_0', date: '02/03/2027', startTime: '09:00' },
      { entryId: 'b', attractionId: 'x_1', date: '', startTime: '15:00' },
      { entryId: 'c', attractionId: 'x_2', date: '01/03/2027', startTime: '10:00' },
    ];
    const stop = { stopId: 's', cityId: 'x', checkIn: '01/03/2027', checkOut: '03/03/2027', selectedAttractions: atts } as unknown as TripStop;

    const sorted = sortPlannedByDate(stop);

    expect(sorted.map(a => `${a.date || '(checkIn)'} ${a.startTime}`))
      .toEqual(['01/03/2027 10:00', '(checkIn) 15:00', '02/03/2027 09:00']);
    expect(stop.selectedAttractions.map(a => a.entryId)).toEqual(['a', 'b', 'c']);
  });
});
