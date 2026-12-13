
import { supabase } from '../lib/supabase';

/**
 * Creates an event request for VILORA.
 * This is a request awaiting admin review, NOT a confirmed booking.
 */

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
  // Validate required information
  const requiredFields = {
    customerName,
    customerPhone,
    eventType,
    eventDate,
    city,
    guestCount
  };

  for (const [field, value] of Object.entries(requiredFields)) {
    if (value === undefined || value === null || String(value).trim() === '') {
      throw new Error(`Missing required field: ${field}`);
    }
  }

  if (!/^[0-9+\s()-]{8,20}$/.test(customerPhone)) {
    throw new Error('Please enter a valid phone number.');
  }

  if (!Number.isInteger(Number(guestCount)) || Number(guestCount) < 1) {
    throw new Error('Guest count must be at least 1.');
  }

  const selectedDate = new Date(`${eventDate}T00:00:00`);

  if (Number.isNaN(selectedDate.getTime())) {
    throw new Error('Invalid event date.');
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (selectedDate < today) {
    throw new Error('Event date cannot be in the past.');
  }

  if (!Array.isArray(items)) {
    throw new Error('Invalid booking items.');
  }

  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError) throw authError;

  if (!user) {
    throw new Error('Please sign in before submitting your request.');
  }

  const request = {
    customer_id: user.id,
    customer_name: customerName.trim(),
    customer_phone: customerPhone.trim(),
    event_type: eventType,
    event_date: eventDate,
    city: city.trim(),
    neighborhood: neighborhood?.trim() || null,
    guest_count: Number(guestCount),
    budget: budget ? Number(budget) : null,
    notes: notes?.trim() || null,
    status: 'pending_review'
  };

  const { data, error } = await supabase
    .from('orders')
    .insert(request)
    .select()
    .single();

  if (error) {
    console.error('VILORA booking request error:', error);
    throw new Error('Could not submit your request. Please try again.');
  }

  return {
    success: true,
    status: 'pending_review',
    message: 'Your event request has been submitted for review.',
    booking: data
  };
}
