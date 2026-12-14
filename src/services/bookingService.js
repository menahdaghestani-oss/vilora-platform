
import { supabase } from '../lib/supabase';

export async function createBookingRequest({
  customerName,
  customerPhone,
  eventType,
  eventDate,
  city,
  neighborhood,
  guestCount,
  budget,
  notes,
  items = []
}) {
  // 1. Check database connection
  if (!supabase) {
    throw new Error(
      'VILORA database is not configured yet. Please try again after setup.'
    );
  }

  // 2. Validate required fields
  const requiredFields = {
    customerName,
    customerPhone,
    eventType,
    eventDate,
    city,
    guestCount
  };

  for (const [field, value] of Object.entries(requiredFields)) {
    if (
      value === undefined ||
      value === null ||
      String(value).trim() === ''
    ) {
      throw new Error(`Please complete the required field: ${field}`);
    }
  }

  // 3. Clean and validate text
  const cleanName = String(customerName).trim();
  const cleanPhone = String(customerPhone).trim();
  const cleanEventType = String(eventType).trim();
  const cleanCity = String(city).trim();
  const cleanNeighborhood = String(neighborhood || '').trim();
  const cleanNotes = String(notes || '').trim();

  if (cleanName.length < 2) {
    throw new Error('Please enter a valid customer name.');
  }

  if (!/^[0-9+\s()-]{8,20}$/.test(cleanPhone)) {
    throw new Error('Please enter a valid phone number.');
  }

  // 4. Validate guest count
  const guests = Number(guestCount);

  if (!Number.isSafeInteger(guests) || guests < 1) {
    throw new Error(
      'Guest count must be a whole number greater than zero.'
    );
  }

  // 5. Validate event date
  const date = String(eventDate).trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Enter the event date as YYYY-MM-DD.');
  }

  const parsedDate = new Date(`${date}T00:00:00Z`);

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('Please enter a valid event date.');
  }

  const now = new Date();

  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')
  ].join('-');

  if (date < today) {
    throw new Error('Event date cannot be in the past.');
  }

  // 6. Validate budget
  let cleanBudget = null;

  if (budget !== undefined && budget !== null && budget !== '') {
    cleanBudget = Number(budget);

    if (!Number.isFinite(cleanBudget) || cleanBudget < 0) {
      throw new Error('Please enter a valid budget.');
    }

    cleanBudget = Math.round(cleanBudget * 100) / 100;
  }

  // 7. Validate service items
  if (!Array.isArray(items)) {
    throw new Error('Invalid service selection.');
  }

  if (items.length > 0) {
    throw new Error(
      'Service selection is not available yet. Please submit the event details only.'
    );
  }

  // 8. Verify authenticated customer
  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError) {
    throw new Error(
      'Could not verify your account. Please sign in again.'
    );
  }

  if (!user) {
    throw new Error(
      'Please sign in before submitting your request.'
    );
  }

  // 9. Prepare event request
  const request = {
    customer_id: user.id,
    customer_name: cleanName,
    customer_phone: cleanPhone,
    event_type: cleanEventType,
    event_date: date,
    city: cleanCity,
    neighborhood: cleanNeighborhood || null,
    guest_count: guests,
    budget: cleanBudget,
    notes: cleanNotes || null,
    status: 'pending_review'
  };

  // 10. Save request in Supabase
  const { data, error } = await supabase
    .from('orders')
    .insert(request)
    .select('id, status, event_date, created_at')
    .single();

  if (error) {
    console.error('VILORA booking error:', error);

    throw new Error(
      'Your request could not be saved. Please try again later.'
    );
  }

  if (!data || !data.id) {
    throw new Error(
      'The request was not saved correctly. Please try again.'
    );
  }

  // 11. Return saved request and booking number
  return {
    success: true,
    id: data.id,
    status: data.status,
    message: 'Your event request has been submitted.',
    booking: data
  };
}
