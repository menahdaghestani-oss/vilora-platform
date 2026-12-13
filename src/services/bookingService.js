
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
  // Required fields
  const required = {
    customerName,
    customerPhone,
    eventType,
    eventDate,
    city,
    guestCount
  };

  for (const [field, value] of Object.entries(required)) {
    if (
      value === undefined ||
      value === null ||
      String(value).trim() === ''
    ) {
      throw new Error(`Missing required field: ${field}`);
    }
  }

  // Phone validation
  const cleanPhone = String(customerPhone).trim();

  if (!/^[0-9+\s()-]{8,20}$/.test(cleanPhone)) {
    throw new Error('Please enter a valid phone number.');
  }

  // Guest validation
  const guests = Number(guestCount);

  if (!Number.isInteger(guests) || guests < 1) {
    throw new Error('Enter a valid number of guests.');
  }

  // Date validation
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    throw new Error('Date must use YYYY-MM-DD format.');
  }

  const selectedDate = new Date(`${eventDate}T00:00:00Z`);

  if (
    Number.isNaN(selectedDate.getTime()) ||
    selectedDate.toISOString().slice(0, 10) !== eventDate
  ) {
    throw new Error('Invalid event date.');
  }

  const today = new Date().toISOString().slice(0, 10);

  if (eventDate < today) {
    throw new Error('Event date cannot be in the past.');
  }

  // Budget validation
  let cleanBudget = null;

  if (budget !== undefined && budget !== null && budget !== '') {
    cleanBudget = Number(budget);

    if (!Number.isFinite(cleanBudget) || cleanBudget < 0) {
      throw new Error('Enter a valid budget.');
    }
  }

  // Items are not enabled until the service-selection
  // interface and atomic database operation are implemented.
  if (!Array.isArray(items) || items.length > 0) {
    throw new Error(
      'Service selection is not available yet.'
    );
  }

  // Authentication
  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError) throw authError;

  if (!user) {
    throw new Error('Please sign in before submitting your request.');
  }

  // Create event request
  const request = {
    customer_id: user.id,
    customer_name: customerName.trim(),
    customer_phone: cleanPhone,
    event_type: eventType.trim(),
    event_date: eventDate,
    city: city.trim(),
    neighborhood: neighborhood?.trim() || null,
    guest_count: guests,
    budget: cleanBudget,
    notes: notes?.trim() || null,
    status: 'pending_review'
  };

  const { data, error } = await supabase
    .from('orders')
    .insert(request)
    .select('id, status, event_date, created_at')
    .single();

  if (error) {
    console.error('VILORA booking error:', error);
    throw new Error(
      'Could not submit your request. Please try again.'
    );
  }

  return {
    success: true,
    id: data.id,
    status: data.status,
    message: 'Your event request has been submitted.',
    booking: data
  };
}
