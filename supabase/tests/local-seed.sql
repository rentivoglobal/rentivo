-- Made-up people and homes for trying the site locally. Every password is "password1".
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
 ('00000000-0000-4000-8000-000000000001', 'team@example.com', '{"full_name":"Bisi Team"}'),
 ('00000000-0000-4000-8000-000000000002', 'landlord@example.com', '{"full_name":"Tunde Adeyemi","role":"landlord","phone":"08030000002"}'),
 ('00000000-0000-4000-8000-000000000003', 'new-landlord@example.com', '{"full_name":"Tunde Adeyemi","role":"landlord","phone":""}'),
 ('00000000-0000-4000-8000-000000000004', 'agent@example.com', '{"full_name":"Femi Ojo","role":"agent","phone":"08030000004","agency_name":"Ojo Homes"}'),
 ('00000000-0000-4000-8000-000000000005', 'renter@example.com', '{"full_name":"Ada Bello","phone":"08030000005"}'),
 ('00000000-0000-4000-8000-000000000006', 'renter2@example.com', '{"full_name":"Ife Cole","phone":"08030000006"}');
UPDATE public.users SET role = 'admin' WHERE email = 'team@example.com';
INSERT INTO public.lister_applications (user_id, status, connection, phone, bank_name, bank_code, account_number, account_name, bank_matched, papers, submitted_at) VALUES
 ('00000000-0000-4000-8000-000000000002', 'approved', 'owner', '08030000002', 'GTBank', '058', '0123456789', 'ADEYEMI TUNDE LANRE', TRUE, '{}', NOW() - INTERVAL '30 days'),
 ('00000000-0000-4000-8000-000000000004', 'pending', 'agent', '08030000004', 'Zenith Bank', '057', '8123456789', 'GOLDEN KEY PROPERTIES LTD', FALSE,
  '{"id":{"path":"00000000-0000-4000-8000-000000000004/id.png","name":"passport.png"},"right_to_let":{"path":"00000000-0000-4000-8000-000000000004/let.pdf","name":"letter from owner.pdf"}}', NOW() - INTERVAL '1 day');
UPDATE public.lister_applications SET bank_mismatch_reason = 'company account' WHERE status = 'pending';
INSERT INTO public.listings (id, owner_user_id, title, description, category, property_type, status, is_approved, is_verified, price_amount, city_id, area_id, address_summary, bedrooms, bathrooms, amenities, created_at)
SELECT ('10000000-0000-4000-8000-00000000000' || v.n)::uuid, '00000000-0000-4000-8000-000000000002', v.title,
  'A quiet home close to shops and transport, with prepaid meter and running water.', 'residential', v.kind::property_type, v.status::listing_status, v.status <> 'pending_approval', v.n = 1,
  v.price * 100, a.city_id, a.id, a.name || ', Ibadan', v.beds, v.beds, '["Prepaid meter","Borehole water","Parking"]', NOW() - make_interval(days => 10 - v.n)
FROM (VALUES (1, '3 bedroom flat in Bodija', 'flat_apartment', 'active', 1800000, 'Bodija', 3), (2, '2 bedroom flat in Akobo', 'flat_apartment', 'active', 950000, 'Akobo', 2),
  (3, 'Self contain near UI', 'self_contain', 'active', 350000, 'UI / Samonda', 1), (4, '4 bedroom duplex in Jericho', 'duplex', 'pending_approval', 4500000, 'Jericho', 4),
  (5, '2 bedroom flat in Oluyole', 'flat_apartment', 'unavailable', 1100000, 'Oluyole', 2)) AS v(n, title, kind, status, price, area, beds)
JOIN public.areas a ON a.name = v.area;
UPDATE public.listings SET paused_reason = 'plan' WHERE status = 'unavailable';
INSERT INTO public.listing_photos (listing_id, imagekit_file_id, url, thumbnail_url, is_primary)
SELECT id, 'seed-' || id, '/shortlet-apartment.jpg', '/shortlet-apartment.jpg', TRUE FROM public.listings;
INSERT INTO public.listing_private_details (listing_id, address_full) SELECT id, '12 Example Close, ' || address_summary FROM public.listings;
