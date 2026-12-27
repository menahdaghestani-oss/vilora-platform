-- Accept common iPhone photo formats in the private receipt bucket.
update storage.buckets
set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf']
where id = 'vilora-payment-receipts';
