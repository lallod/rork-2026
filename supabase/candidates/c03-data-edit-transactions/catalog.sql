-- Generated from the existing editor allowlists. Regenerate with admin-data-edit-catalog.cjs --write.
-- Apply only after storage.sql and before operations.sql, in the same deployment transaction.
create or replace function c03_data_edits.config(operation text, key text)
returns jsonb language sql immutable set search_path = pg_catalog as $fn$
  select $catalog${
  "master": {
    "profile_option_groups": {
      "table": "profile_option_groups",
      "targetType": "profile_option_group",
      "idField": "id",
      "fields": {
        "slug": "text",
        "label": "text",
        "description": "text",
        "sort_order": "integer",
        "active": "boolean",
        "metadata": "json"
      }
    },
    "profile_options": {
      "table": "profile_options",
      "targetType": "profile_option",
      "idField": "id",
      "fields": {
        "group_slug": "text",
        "value": "text",
        "label": "text",
        "keywords": "text_array",
        "sort_order": "integer",
        "active": "boolean",
        "metadata": "json"
      }
    },
    "service_category_options": {
      "table": "service_category_options",
      "targetType": "service_category_option",
      "idField": "id",
      "fields": {
        "parent_slug": "text",
        "slug": "text",
        "label": "text",
        "audience": "text",
        "icon": "text",
        "sort_order": "integer",
        "active": "boolean",
        "metadata": "json"
      }
    },
    "event_categories": {
      "table": "event_categories",
      "targetType": "event_category",
      "idField": "id",
      "fields": {
        "slug": "text",
        "label": "text",
        "sort_order": "integer",
        "active": "boolean",
        "metadata": "json"
      }
    },
    "question_categories": {
      "table": "question_categories",
      "targetType": "question_category",
      "idField": "id",
      "fields": {
        "slug": "text",
        "label": "text",
        "sort_order": "integer",
        "active": "boolean",
        "metadata": "json"
      }
    },
    "report_categories": {
      "table": "report_categories",
      "targetType": "report_category",
      "idField": "id",
      "fields": {
        "slug": "text",
        "label": "text",
        "severity": "text",
        "sort_order": "integer",
        "active": "boolean",
        "metadata": "json"
      }
    },
    "safety_content_pages": {
      "table": "safety_content_pages",
      "targetType": "safety_content_page",
      "idField": "id",
      "fields": {
        "slug": "text",
        "title": "text",
        "body": "text",
        "locale": "text",
        "active": "boolean",
        "sort_order": "integer",
        "metadata": "json"
      }
    },
    "membership_plans": {
      "table": "membership_plans",
      "targetType": "membership_plan",
      "idField": "id",
      "adminRoles": [
        "super_admin"
      ],
      "fields": {
        "slug": "text",
        "name": "text",
        "description": "text",
        "price_label": "text",
        "features": "text_array",
        "limits": "json",
        "active": "boolean",
        "sort_order": "integer",
        "metadata": "json"
      }
    },
    "feature_flags": {
      "table": "feature_flags",
      "targetType": "feature_flag",
      "idField": "id",
      "adminRoles": [
        "super_admin"
      ],
      "fields": {
        "key": "text",
        "label": "text",
        "description": "text",
        "enabled": "boolean",
        "audience": "text",
        "metadata": "json"
      }
    },
    "app_content_blocks": {
      "table": "app_content_blocks",
      "targetType": "app_content_block",
      "idField": "id",
      "fields": {
        "slug": "text",
        "area": "text",
        "title": "text",
        "body": "text",
        "image_key": "text",
        "cta_label": "text",
        "cta_target": "text",
        "locale": "text",
        "active": "boolean",
        "sort_order": "integer",
        "metadata": "json"
      }
    }
  },
  "profile": {
    "profile": {
      "table": "profiles",
      "targetType": "profile",
      "mode": "update",
      "fields": {
        "display_name": "text",
        "gender": "text",
        "birthday": "date",
        "bio": "text",
        "about": "text",
        "occupation": "text_array",
        "education": "text",
        "interests": "text_array",
        "profile_visibility": "text",
        "zodiac_sign": "text",
        "personality_type": "text",
        "onboarding_step": "text"
      }
    },
    "location": {
      "table": "user_locations",
      "targetType": "user_location",
      "mode": "upsert",
      "fields": {
        "city": "text",
        "country": "text",
        "latitude": "float",
        "longitude": "float",
        "source": "text"
      }
    },
    "culture": {
      "table": "kurdish_culture_info",
      "targetType": "kurdish_culture_info",
      "mode": "upsert",
      "fields": {
        "region": "text",
        "hometown": "text",
        "dialects": "text_array",
        "culture_interests": "text_array",
        "dialect": "text",
        "tribe": "text",
        "traditional_dance": "text_array",
        "favorite_kurdish_food": "text_array",
        "favorite_kurdish_music": "text_array",
        "kurdish_values": "text_array",
        "kurdish_heroes": "text_array",
        "mother_tongue_level": "text",
        "other_languages": "text_array",
        "diaspora_generation": "text",
        "newroz_celebration": "text",
        "connection_to_homeland": "text"
      }
    },
    "dating": {
      "table": "dating_preferences",
      "targetType": "dating_preferences",
      "mode": "upsert",
      "fields": {
        "min_age": "integer",
        "max_age": "integer",
        "max_distance_km": "integer",
        "gender_preferences": "text_array",
        "region_preferences": "text_array",
        "relationship_intent": "text",
        "lifestyle_interests": "text_array",
        "looking_for": "text",
        "relationship_status": "text",
        "height_cm": "integer",
        "height_label": "text",
        "body_type": "text",
        "smoking": "text",
        "drinking": "text",
        "religion": "text",
        "religious_level": "text",
        "wants_children": "text",
        "family_oriented": "boolean",
        "love_language": "text",
        "dealbreakers": "text_array",
        "ideal_date": "text",
        "green_flags": "text_array"
      }
    },
    "settings": {
      "table": "user_settings",
      "targetType": "user_settings",
      "mode": "upsert",
      "fields": {
        "app_language": "text",
        "city": "text",
        "country": "text",
        "profile_visibility": "text",
        "age_min": "integer",
        "age_max": "integer",
        "distance_km": "integer",
        "gender_preference": "text",
        "relationship_intent": "text",
        "region_preference": "text",
        "verified_only": "boolean",
        "online_only": "boolean",
        "with_photos_only": "boolean",
        "notification_preferences": "json",
        "privacy_preferences": "json"
      }
    }
  },
  "content": {
    "service_provider": {
      "table": "service_providers",
      "targetType": "service_provider",
      "fields": {
        "display_name": "text",
        "business_name": "text",
        "bio": "text",
        "category": "text",
        "subcategories": "text_array",
        "location_label": "text",
        "city": "text",
        "country": "text",
        "latitude": "float",
        "longitude": "float",
        "price_indication": "text",
        "tags": "text_array"
      }
    },
    "service": {
      "table": "services",
      "targetType": "service",
      "fields": {
        "title": "text",
        "description": "text",
        "price_label": "text",
        "location_label": "text",
        "duration_label": "text",
        "tags": "text_array",
        "sort_order": "integer"
      }
    },
    "service_offering": {
      "table": "service_offerings",
      "targetType": "service_offering",
      "fields": {
        "name": "text",
        "description": "text",
        "price_label": "text",
        "duration_label": "text",
        "sort_order": "integer"
      }
    },
    "event": {
      "table": "events",
      "targetType": "event",
      "fields": {
        "title": "text",
        "description": "text",
        "starts_at": "date_time",
        "ends_at": "date_time",
        "category": "text",
        "language": "text",
        "venue_name": "text",
        "address": "text",
        "city": "text",
        "country": "text",
        "latitude": "float",
        "longitude": "float",
        "capacity": "integer",
        "ticket_url": "text",
        "external_url": "text",
        "visibility": "text",
        "cover_image_url": "text"
      }
    },
    "question": {
      "table": "questions",
      "targetType": "question",
      "fields": {
        "title": "text",
        "body": "text",
        "category": "text",
        "city": "text",
        "country": "text",
        "language": "text",
        "is_anonymous": "boolean",
        "visibility": "text"
      }
    },
    "answer": {
      "table": "answers",
      "targetType": "answer",
      "fields": {
        "body": "text",
        "is_best_answer": "boolean"
      }
    },
    "post": {
      "table": "posts",
      "targetType": "post",
      "fields": {
        "body": "text",
        "hashtags": "text_array",
        "visibility": "text",
        "mood": "text",
        "post_type": "text",
        "city": "text",
        "country": "text",
        "language": "text",
        "location_label": "text",
        "latitude": "float",
        "longitude": "float"
      }
    },
    "post_comment": {
      "table": "post_comments",
      "targetType": "post_comment",
      "fields": {
        "body": "text"
      }
    },
    "story": {
      "table": "stories",
      "targetType": "story",
      "fields": {
        "caption": "text",
        "expires_at": "date_time"
      }
    },
    "report": {
      "table": "reports",
      "targetType": "report",
      "fields": {
        "category": "text",
        "severity": "text",
        "resolution_note": "text"
      }
    },
    "profile_photo": {
      "table": "profile_photos",
      "targetType": "profile_photo",
      "fields": {
        "sort_order": "integer",
        "is_primary": "boolean",
        "face_required": "boolean",
        "rejection_reason": "text"
      }
    },
    "profile_verification": {
      "table": "profile_verifications",
      "targetType": "profile_verification",
      "fields": {
        "rejection_reason": "text"
      }
    },
    "service_review": {
      "table": "service_reviews",
      "targetType": "service_review",
      "fields": {
        "rating": "integer",
        "body": "text"
      }
    }
  }
}$catalog$::jsonb -> operation -> key;
$fn$;
revoke all on function c03_data_edits.config(text,text) from public, anon, authenticated, service_role;
