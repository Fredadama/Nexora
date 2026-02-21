-- ═══════════════════════════════════════════════════════════════════════════
-- Nexora — Mock Seed Data
--
-- Realistic product data for 6 major vendors across 6 categories.
-- This gives you a working demo without building a scraper first.
--
-- Run AFTER schema.sql:
--   psql -U postgres -d nexora -f seed_mock_data.sql
--
-- Product categories focused on property/facility management.
-- All prices reflect realistic market rates as of 2024.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Vendors ────────────────────────────────────────────────────────────────

INSERT INTO vendors (name, display_name, base_url) VALUES
    ('Grainger',          'Grainger',          'https://www.grainger.com'),
    ('HD Supply',         'HD Supply',          'https://www.hdsupply.com'),
    ('Lowes',             'Lowe''s Pro',        'https://www.lowes.com'),
    ('Amazon Business',   'Amazon Business',    'https://business.amazon.com'),
    ('Fastenal',          'Fastenal',           'https://www.fastenal.com'),
    ('Zoro',              'Zoro',               'https://www.zoro.com')
ON CONFLICT (name) DO NOTHING;

-- ─── Categories ─────────────────────────────────────────────────────────────

INSERT INTO categories (name, slug) VALUES
    ('HVAC & Filters',              'hvac-filters'),
    ('Cleaning Supplies & Chemicals', 'cleaning-supplies'),
    ('Plumbing Fixtures & Fittings', 'plumbing'),
    ('Safety & PPE',                'safety-ppe'),
    ('Janitorial Supplies',         'janitorial'),
    ('Lighting',                    'lighting'),
    ('Hardware & Fasteners',        'hardware-fasteners'),
    ('Electrical Supplies',         'electrical')
ON CONFLICT (name) DO NOTHING;

-- ═══════════════════════════════════════════════════════════════════════════
-- CATEGORY 1: HVAC & Filters
-- Scenario: Property manager on Grainger buying 20x25x1 MERV-13 filters.
-- Nexora shows the same filter is $3.50 cheaper at Zoro.
-- ═══════════════════════════════════════════════════════════════════════════

WITH cat AS (SELECT id FROM categories WHERE slug = 'hvac-filters'),
     v_grainger AS (SELECT id FROM vendors WHERE name = 'Grainger'),
     v_lowes AS (SELECT id FROM vendors WHERE name = 'Lowes'),
     v_amazon AS (SELECT id FROM vendors WHERE name = 'Amazon Business'),
     v_zoro AS (SELECT id FROM vendors WHERE name = 'Zoro'),
     v_hdsupply AS (SELECT id FROM vendors WHERE name = 'HD Supply'),
     v_fastenal AS (SELECT id FROM vendors WHERE name = 'Fastenal'),

inserted AS (
    INSERT INTO products (vendor_id, category_id, title, normalized_title, sku, brand, unit_type, unit_quantity, specs, product_url) VALUES
    ((SELECT id FROM v_grainger), (SELECT id FROM cat),
     'Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter',
     'Air Filter 20x25x1 MERV-13',
     '6KYA4', '3M Filtrete', 'each', 1,
     '{"size": "20x25x1", "merv_rating": "12", "thickness": "1 inch"}',
     'https://www.grainger.com/product/6KYA4'),

    ((SELECT id FROM v_lowes), (SELECT id FROM cat),
     'Filtrete 20x25x1 MPR 1500 Air Filter (4-Pack)',
     'Air Filter 20x25x1 MERV-13',
     '1001799735', '3M Filtrete', 'pack', 4,
     '{"size": "20x25x1", "merv_rating": "13", "thickness": "1 inch", "pack_size": "4"}',
     'https://www.lowes.com/pd/1001799735'),

    ((SELECT id FROM v_amazon), (SELECT id FROM cat),
     'Nordic Pure 20x25x1 MERV 13 Air Filter, Pack of 6',
     'Air Filter 20x25x1 MERV-13',
     'B00H8IKJDS', 'Nordic Pure', 'pack', 6,
     '{"size": "20x25x1", "merv_rating": "13", "thickness": "1 inch", "pack_size": "6"}',
     'https://www.amazon.com/dp/B00H8IKJDS'),

    ((SELECT id FROM v_zoro), (SELECT id FROM cat),
     'AIRx HEALTH 20x25x1 MERV 13 Air Filter - Made in the USA - Box of 6',
     'Air Filter 20x25x1 MERV-13',
     'AIRX-20251-M13-6', 'AIRx', 'pack', 6,
     '{"size": "20x25x1", "merv_rating": "13", "thickness": "1 inch", "pack_size": "6"}',
     'https://www.zoro.com/airx-air-filter-merv13-20x25x1'),

    ((SELECT id FROM v_hdsupply), (SELECT id FROM cat),
     'Honeywell Home 20x25x1 FPR 9 Allergen Plus Odor Reduction Air Filter',
     'Air Filter 20x25x1 MERV-11',
     'FC100A1037', 'Honeywell Home', 'each', 1,
     '{"size": "20x25x1", "merv_rating": "11", "thickness": "1 inch"}',
     'https://www.hdsupply.com/product/FC100A1037')
    RETURNING id, title, unit_type, unit_quantity
)
INSERT INTO prices (product_id, price, price_per_unit, is_current)
SELECT
    i.id,
    CASE i.title
        WHEN 'Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter' THEN 14.99
        WHEN 'Filtrete 20x25x1 MPR 1500 Air Filter (4-Pack)' THEN 44.96
        WHEN 'Nordic Pure 20x25x1 MERV 13 Air Filter, Pack of 6' THEN 59.99
        WHEN 'AIRx HEALTH 20x25x1 MERV 13 Air Filter - Made in the USA - Box of 6' THEN 49.99
        WHEN 'Honeywell Home 20x25x1 FPR 9 Allergen Plus Odor Reduction Air Filter' THEN 11.97
    END AS price,
    CASE i.title
        WHEN 'Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter' THEN 14.99
        WHEN 'Filtrete 20x25x1 MPR 1500 Air Filter (4-Pack)' THEN 11.24
        WHEN 'Nordic Pure 20x25x1 MERV 13 Air Filter, Pack of 6' THEN 9.99
        WHEN 'AIRx HEALTH 20x25x1 MERV 13 Air Filter - Made in the USA - Box of 6' THEN 8.33
        WHEN 'Honeywell Home 20x25x1 FPR 9 Allergen Plus Odor Reduction Air Filter' THEN 11.97
    END AS price_per_unit,
    true
FROM inserted i;

-- ═══════════════════════════════════════════════════════════════════════════
-- CATEGORY 2: Cleaning Supplies
-- Scenario: Property manager buying commercial floor cleaner at HD Supply.
-- ═══════════════════════════════════════════════════════════════════════════

WITH cat AS (SELECT id FROM categories WHERE slug = 'cleaning-supplies'),
     v_grainger AS (SELECT id FROM vendors WHERE name = 'Grainger'),
     v_hdsupply AS (SELECT id FROM vendors WHERE name = 'HD Supply'),
     v_amazon AS (SELECT id FROM vendors WHERE name = 'Amazon Business'),
     v_zoro AS (SELECT id FROM vendors WHERE name = 'Zoro'),
     v_fastenal AS (SELECT id FROM vendors WHERE name = 'Fastenal'),

inserted AS (
    INSERT INTO products (vendor_id, category_id, title, normalized_title, sku, brand, unit_type, unit_quantity, specs, product_url) VALUES
    ((SELECT id FROM v_hdsupply), (SELECT id FROM cat),
     'Zep Neutral Floor Cleaner Concentrate 1 Gallon',
     'Neutral pH Floor Cleaner Concentrate 1 Gallon',
     'ZUNEUT128', 'Zep', 'gallon', 1,
     '{"ph": "neutral", "concentrate": true, "surface": "hard floors", "scent": "light citrus"}',
     'https://www.hdsupply.com/product/ZUNEUT128'),

    ((SELECT id FROM v_grainger), (SELECT id FROM cat),
     'Betco 1 gal Liquid Neutral Floor Cleaner, Fresh Scent',
     'Neutral pH Floor Cleaner Concentrate 1 Gallon',
     '54YT63', 'Betco', 'gallon', 1,
     '{"ph": "neutral", "concentrate": true, "surface": "hard floors", "scent": "fresh"}',
     'https://www.grainger.com/product/54YT63'),

    ((SELECT id FROM v_amazon), (SELECT id FROM cat),
     'Rejuvenate 128oz Professional High Gloss Luxury Vinyl Plank Floor Cleaner',
     'Vinyl Floor Cleaner 1 Gallon',
     'B07WNF4DY7', 'Rejuvenate', 'gallon', 1,
     '{"surface": "vinyl plank", "concentrate": false, "finish": "high gloss"}',
     'https://www.amazon.com/dp/B07WNF4DY7'),

    ((SELECT id FROM v_zoro), (SELECT id FROM cat),
     'Simple Green 1 Gallon Concentrated All-Purpose Cleaner',
     'All Purpose Cleaner Concentrate 1 Gallon',
     'G1255529', 'Simple Green', 'gallon', 1,
     '{"concentrate": true, "surface": "multi-surface", "formula": "biodegradable"}',
     'https://www.zoro.com/simple-green-all-purpose-cleaner'),

    ((SELECT id FROM v_fastenal), (SELECT id FROM cat),
     'Betco Fight-Bac RTU Disinfectant Cleaner, 1 Gallon',
     'Disinfectant Cleaner 1 Gallon Ready to Use',
     '0380630', 'Betco', 'gallon', 1,
     '{"type": "disinfectant", "concentrate": false, "epa_registered": true}',
     'https://www.fastenal.com/products/details/0380630')
    RETURNING id, title
)
INSERT INTO prices (product_id, price, price_per_unit, is_current)
SELECT
    i.id,
    CASE i.title
        WHEN 'Zep Neutral Floor Cleaner Concentrate 1 Gallon' THEN 29.97
        WHEN 'Betco 1 gal Liquid Neutral Floor Cleaner, Fresh Scent' THEN 22.40
        WHEN 'Rejuvenate 128oz Professional High Gloss Luxury Vinyl Plank Floor Cleaner' THEN 19.99
        WHEN 'Simple Green 1 Gallon Concentrated All-Purpose Cleaner' THEN 14.99
        WHEN 'Betco Fight-Bac RTU Disinfectant Cleaner, 1 Gallon' THEN 18.50
    END AS price,
    CASE i.title
        WHEN 'Zep Neutral Floor Cleaner Concentrate 1 Gallon' THEN 29.97
        WHEN 'Betco 1 gal Liquid Neutral Floor Cleaner, Fresh Scent' THEN 22.40
        WHEN 'Rejuvenate 128oz Professional High Gloss Luxury Vinyl Plank Floor Cleaner' THEN 19.99
        WHEN 'Simple Green 1 Gallon Concentrated All-Purpose Cleaner' THEN 14.99
        WHEN 'Betco Fight-Bac RTU Disinfectant Cleaner, 1 Gallon' THEN 18.50
    END AS price_per_unit,
    true
FROM inserted i;

-- ═══════════════════════════════════════════════════════════════════════════
-- CATEGORY 3: Safety & PPE
-- Scenario: Property manager buying N95 respirators for maintenance staff.
-- ═══════════════════════════════════════════════════════════════════════════

WITH cat AS (SELECT id FROM categories WHERE slug = 'safety-ppe'),
     v_grainger AS (SELECT id FROM vendors WHERE name = 'Grainger'),
     v_hdsupply AS (SELECT id FROM vendors WHERE name = 'HD Supply'),
     v_amazon AS (SELECT id FROM vendors WHERE name = 'Amazon Business'),
     v_zoro AS (SELECT id FROM vendors WHERE name = 'Zoro'),
     v_fastenal AS (SELECT id FROM vendors WHERE name = 'Fastenal'),
     v_lowes AS (SELECT id FROM vendors WHERE name = 'Lowes'),

inserted AS (
    INSERT INTO products (vendor_id, category_id, title, normalized_title, sku, brand, unit_type, unit_quantity, specs, product_url) VALUES
    ((SELECT id FROM v_grainger), (SELECT id FROM cat),
     '3M N95 Particulate Respirator 8210, Box of 20',
     'N95 Respirator Mask',
     '6KYA4', '3M', 'pack', 20,
     '{"filtration": "N95", "style": "flat fold", "valve": false, "niosh_approved": true}',
     'https://www.grainger.com/product/3M-N95-8210'),

    ((SELECT id FROM v_amazon), (SELECT id FROM cat),
     '3M Aura Particulate Respirator 9205+, N95 (Pack of 20)',
     'N95 Respirator Mask',
     'B08NSQFZPR', '3M', 'pack', 20,
     '{"filtration": "N95", "style": "cup", "valve": false, "niosh_approved": true}',
     'https://www.amazon.com/dp/B08NSQFZPR'),

    ((SELECT id FROM v_fastenal), (SELECT id FROM cat),
     'Honeywell North N95 Flatfold Disposable Respirator, 20/Box',
     'N95 Respirator Mask',
     'DC365N95DD', 'Honeywell', 'pack', 20,
     '{"filtration": "N95", "style": "flat fold", "valve": false, "niosh_approved": true}',
     'https://www.fastenal.com/products/details/DC365N95DD'),

    ((SELECT id FROM v_zoro), (SELECT id FROM cat),
     'Moldex N95 Particulate Respirator 2200, Box of 20',
     'N95 Respirator Mask',
     'G5597946', 'Moldex', 'pack', 20,
     '{"filtration": "N95", "style": "cup", "valve": false, "niosh_approved": true}',
     'https://www.zoro.com/moldex-n95-respirator'),

    ((SELECT id FROM v_lowes), (SELECT id FROM cat),
     '3M Performance Plus N95 Respirator (10-Pack)',
     'N95 Respirator Mask',
     '5012651', '3M', 'pack', 10,
     '{"filtration": "N95", "style": "cup", "valve": false, "niosh_approved": true, "pack_size": "10"}',
     'https://www.lowes.com/pd/5012651')
    RETURNING id, title, unit_quantity
)
INSERT INTO prices (product_id, price, price_per_unit, is_current)
SELECT
    i.id,
    CASE i.title
        WHEN '3M N95 Particulate Respirator 8210, Box of 20' THEN 24.99
        WHEN '3M Aura Particulate Respirator 9205+, N95 (Pack of 20)' THEN 19.97
        WHEN 'Honeywell North N95 Flatfold Disposable Respirator, 20/Box' THEN 16.50
        WHEN 'Moldex N95 Particulate Respirator 2200, Box of 20' THEN 14.98
        WHEN '3M Performance Plus N95 Respirator (10-Pack)' THEN 12.98
    END AS price,
    CASE i.title
        WHEN '3M N95 Particulate Respirator 8210, Box of 20' THEN 1.25
        WHEN '3M Aura Particulate Respirator 9205+, N95 (Pack of 20)' THEN 0.99
        WHEN 'Honeywell North N95 Flatfold Disposable Respirator, 20/Box' THEN 0.83
        WHEN 'Moldex N95 Particulate Respirator 2200, Box of 20' THEN 0.75
        WHEN '3M Performance Plus N95 Respirator (10-Pack)' THEN 1.30
    END AS price_per_unit,
    true
FROM inserted i;

-- ═══════════════════════════════════════════════════════════════════════════
-- CATEGORY 4: Janitorial Supplies
-- Scenario: Property manager buying trash liners at HD Supply.
-- ═══════════════════════════════════════════════════════════════════════════

WITH cat AS (SELECT id FROM categories WHERE slug = 'janitorial'),
     v_hdsupply AS (SELECT id FROM vendors WHERE name = 'HD Supply'),
     v_grainger AS (SELECT id FROM vendors WHERE name = 'Grainger'),
     v_amazon AS (SELECT id FROM vendors WHERE name = 'Amazon Business'),
     v_zoro AS (SELECT id FROM vendors WHERE name = 'Zoro'),
     v_fastenal AS (SELECT id FROM vendors WHERE name = 'Fastenal'),

inserted AS (
    INSERT INTO products (vendor_id, category_id, title, normalized_title, sku, brand, unit_type, unit_quantity, specs, product_url) VALUES
    ((SELECT id FROM v_hdsupply), (SELECT id FROM cat),
     'Genuine Joe GJO70145 Black Trash Can Liner, 45 Gallon, 40x46, 250/Case',
     'Trash Can Liner 45 Gallon Black 250-Count',
     'GJO70145', 'Genuine Joe', 'case', 250,
     '{"capacity_gal": "45", "color": "black", "dimensions": "40x46", "mil": "0.9"}',
     'https://www.hdsupply.com/product/GJO70145'),

    ((SELECT id FROM v_grainger), (SELECT id FROM cat),
     'Ability One 45 gal Black Trash Bags, 200/Case, 1.5 mil',
     'Trash Can Liner 45 Gallon Black 200-Count',
     '3CTF7', 'AbilityOne', 'case', 200,
     '{"capacity_gal": "45", "color": "black", "mil": "1.5"}',
     'https://www.grainger.com/product/3CTF7'),

    ((SELECT id FROM v_amazon), (SELECT id FROM cat),
     'Plasticplace 45 Gallon Trash Bags │ 1.5 Mil │ Black Garbage Bags (100 Count)',
     'Trash Can Liner 45 Gallon Black 100-Count',
     'B07QRPD1G9', 'Plasticplace', 'case', 100,
     '{"capacity_gal": "45", "color": "black", "mil": "1.5"}',
     'https://www.amazon.com/dp/B07QRPD1G9'),

    ((SELECT id FROM v_zoro), (SELECT id FROM cat),
     'Berry Global 45 gal Trash Bags, Low Density, Black, 200/Box',
     'Trash Can Liner 45 Gallon Black 200-Count',
     'G3041399', 'Berry Global', 'case', 200,
     '{"capacity_gal": "45", "color": "black", "density": "low"}',
     'https://www.zoro.com/berry-global-trash-bags-45gal')
    RETURNING id, title, unit_quantity
)
INSERT INTO prices (product_id, price, price_per_unit, is_current)
SELECT
    i.id,
    CASE i.title
        WHEN 'Genuine Joe GJO70145 Black Trash Can Liner, 45 Gallon, 40x46, 250/Case' THEN 54.99
        WHEN 'Ability One 45 gal Black Trash Bags, 200/Case, 1.5 mil' THEN 49.75
        WHEN 'Plasticplace 45 Gallon Trash Bags │ 1.5 Mil │ Black Garbage Bags (100 Count)' THEN 19.99
        WHEN 'Berry Global 45 gal Trash Bags, Low Density, Black, 200/Box' THEN 38.40
    END AS price,
    CASE i.title
        WHEN 'Genuine Joe GJO70145 Black Trash Can Liner, 45 Gallon, 40x46, 250/Case' THEN 0.22
        WHEN 'Ability One 45 gal Black Trash Bags, 200/Case, 1.5 mil' THEN 0.25
        WHEN 'Plasticplace 45 Gallon Trash Bags │ 1.5 Mil │ Black Garbage Bags (100 Count)' THEN 0.20
        WHEN 'Berry Global 45 gal Trash Bags, Low Density, Black, 200/Box' THEN 0.19
    END AS price_per_unit,
    true
FROM inserted i;

-- ═══════════════════════════════════════════════════════════════════════════
-- CATEGORY 5: Lighting
-- Scenario: Property manager replacing hallway LED bulbs in bulk.
-- ═══════════════════════════════════════════════════════════════════════════

WITH cat AS (SELECT id FROM categories WHERE slug = 'lighting'),
     v_grainger AS (SELECT id FROM vendors WHERE name = 'Grainger'),
     v_lowes AS (SELECT id FROM vendors WHERE name = 'Lowes'),
     v_amazon AS (SELECT id FROM vendors WHERE name = 'Amazon Business'),
     v_hdsupply AS (SELECT id FROM vendors WHERE name = 'HD Supply'),

inserted AS (
    INSERT INTO products (vendor_id, category_id, title, normalized_title, sku, brand, unit_type, unit_quantity, specs, product_url) VALUES
    ((SELECT id FROM v_grainger), (SELECT id FROM cat),
     'Philips LED 60W Equivalent A19 Daylight Light Bulb (24-Pack)',
     'LED A19 Bulb 60W Equivalent Daylight 24-Pack',
     '5JN88', 'Philips', 'pack', 24,
     '{"wattage_equiv": "60W", "actual_wattage": "8.5W", "color_temp": "5000K", "lumens": "800", "base": "E26"}',
     'https://www.grainger.com/product/5JN88'),

    ((SELECT id FROM v_lowes), (SELECT id FROM cat),
     'GE Relax HD 60-Watt EQ A19 Soft White Medium Base (E-26) LED Bulb (24-Pack)',
     'LED A19 Bulb 60W Equivalent Soft White 24-Pack',
     '890064', 'GE', 'pack', 24,
     '{"wattage_equiv": "60W", "actual_wattage": "10W", "color_temp": "2700K", "lumens": "800", "base": "E26"}',
     'https://www.lowes.com/pd/890064'),

    ((SELECT id FROM v_amazon), (SELECT id FROM cat),
     'Amazon Basics 60W Equivalent, Daylight, Non-Dimmable, A19 LED Light Bulb | 24-Pack',
     'LED A19 Bulb 60W Equivalent Daylight 24-Pack',
     'B07GDBF8VC', 'Amazon Basics', 'pack', 24,
     '{"wattage_equiv": "60W", "actual_wattage": "9W", "color_temp": "5000K", "lumens": "800", "base": "E26"}',
     'https://www.amazon.com/dp/B07GDBF8VC'),

    ((SELECT id FROM v_hdsupply), (SELECT id FROM cat),
     'Sylvania 60W Equivalent Daylight LED A19 Light Bulb Value Line (24 Pack)',
     'LED A19 Bulb 60W Equivalent Daylight 24-Pack',
     '74667', 'Sylvania', 'pack', 24,
     '{"wattage_equiv": "60W", "actual_wattage": "8.5W", "color_temp": "5000K", "lumens": "800", "base": "E26"}',
     'https://www.hdsupply.com/product/74667')
    RETURNING id, title, unit_quantity
)
INSERT INTO prices (product_id, price, price_per_unit, is_current)
SELECT
    i.id,
    CASE i.title
        WHEN 'Philips LED 60W Equivalent A19 Daylight Light Bulb (24-Pack)' THEN 34.99
        WHEN 'GE Relax HD 60-Watt EQ A19 Soft White Medium Base (E-26) LED Bulb (24-Pack)' THEN 27.98
        WHEN 'Amazon Basics 60W Equivalent, Daylight, Non-Dimmable, A19 LED Light Bulb | 24-Pack' THEN 18.99
        WHEN 'Sylvania 60W Equivalent Daylight LED A19 Light Bulb Value Line (24 Pack)' THEN 22.97
    END AS price,
    CASE i.title
        WHEN 'Philips LED 60W Equivalent A19 Daylight Light Bulb (24-Pack)' THEN 1.46
        WHEN 'GE Relax HD 60-Watt EQ A19 Soft White Medium Base (E-26) LED Bulb (24-Pack)' THEN 1.17
        WHEN 'Amazon Basics 60W Equivalent, Daylight, Non-Dimmable, A19 LED Light Bulb | 24-Pack' THEN 0.79
        WHEN 'Sylvania 60W Equivalent Daylight LED A19 Light Bulb Value Line (24 Pack)' THEN 0.96
    END AS price_per_unit,
    true
FROM inserted i;

-- ─── Verification Query ──────────────────────────────────────────────────────
-- Run this to confirm seeding worked:

SELECT
    v.name AS vendor,
    c.name AS category,
    COUNT(DISTINCT p.id) AS products,
    COUNT(DISTINCT pr.id) AS prices
FROM products p
JOIN vendors v ON v.id = p.vendor_id
JOIN categories c ON c.id = p.category_id
LEFT JOIN prices pr ON pr.product_id = p.id AND pr.is_current = true
GROUP BY v.name, c.name
ORDER BY c.name, v.name;
