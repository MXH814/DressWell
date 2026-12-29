// Auto-generated from docs/api/openapi.yaml by generate-contract.mjs.
// Do not edit manually; re-run `node supabase/functions/api-proxy/generate-contract.mjs`.
export const OPENAPI_CONTRACT = {
  "openapiVersion": "0.1.0-draft.2",
  "schemas": {
    "AdviceInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "turns"
      ],
      "properties": {
        "turns": {
          "type": "array",
          "minItems": 1,
          "maxItems": 9,
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 600
          }
        }
      }
    },
    "AdvisorTurnInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "text"
      ],
      "properties": {
        "text": {
          "type": "string",
          "minLength": 1,
          "maxLength": 240,
          "pattern": "\\S"
        },
        "previousSnapshotId": {
          "type": "string",
          "format": "uuid"
        },
        "image": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "model",
            "vector",
            "box"
          ],
          "properties": {
            "model": {
              "type": "string",
              "enum": [
                "mobilenet-v3-small-1"
              ]
            },
            "vector": {
              "type": "array",
              "minItems": 1024,
              "maxItems": 1024,
              "items": {
                "type": "number",
                "minimum": -1,
                "maximum": 1
              }
            },
            "box": {
              "type": "array",
              "minItems": 4,
              "maxItems": 4,
              "items": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              }
            }
          }
        }
      }
    },
    "CandidateInputFields": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "title": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "category": {
          "$ref": "#/components/schemas/GarmentCategory"
        },
        "sourceUrl": {
          "type": [
            "string",
            "null"
          ],
          "format": "uri",
          "pattern": "^https?://"
        },
        "screenshotAssetId": {
          "type": [
            "string",
            "null"
          ],
          "minLength": 1,
          "maxLength": 128
        },
        "spec": {
          "anyOf": [
            {
              "$ref": "#/components/schemas/CandidateSpecInput"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "CandidateSlotSource": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "candidateId"
      ],
      "properties": {
        "type": {
          "type": "string",
          "const": "candidate"
        },
        "candidateId": {
          "$ref": "#/components/schemas/Id"
        }
      }
    },
    "CandidateSpecInput": {
      "type": "object",
      "additionalProperties": false,
      "minProperties": 1,
      "properties": {
        "variantId": {
          "$ref": "#/components/schemas/Id"
        },
        "styleCode": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "color": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "size": {
          "$ref": "#/components/schemas/GarmentText"
        }
      }
    },
    "CandidateState": {
      "type": "string",
      "enum": [
        "saved_candidate",
        "pending_delivery",
        "kept",
        "returned"
      ]
    },
    "CouponMode": {
      "type": "string",
      "enum": [
        "eligible_only",
        "exclude_coupons"
      ],
      "default": "eligible_only"
    },
    "CreateCandidateInput": {
      "allOf": [
        {
          "$ref": "#/components/schemas/CandidateInputFields"
        },
        {
          "required": [
            "title",
            "category"
          ],
          "anyOf": [
            {
              "required": [
                "sourceUrl"
              ],
              "properties": {
                "sourceUrl": {
                  "type": "string"
                }
              }
            },
            {
              "required": [
                "screenshotAssetId"
              ],
              "properties": {
                "screenshotAssetId": {
                  "type": "string"
                }
              }
            }
          ]
        }
      ]
    },
    "CreateWardrobeItemInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "category"
      ],
      "properties": {
        "primaryAssetId": {
          "$ref": "#/components/schemas/Id"
        },
        "title": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "category": {
          "$ref": "#/components/schemas/GarmentCategory"
        },
        "brand": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "color": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "size": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "sceneTags": {
          "$ref": "#/components/schemas/TagList"
        },
        "notes": {
          "type": "string",
          "maxLength": 500
        }
      }
    },
    "EditableWearability": {
      "type": "string",
      "enum": [
        "wearable",
        "unavailable"
      ]
    },
    "Email": {
      "type": "string",
      "format": "email",
      "maxLength": 254
    },
    "FeedbackInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "version",
        "text",
        "positions"
      ],
      "properties": {
        "version": {
          "$ref": "#/components/schemas/OutfitVersion"
        },
        "text": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        },
        "positions": {
          "type": "array",
          "minItems": 1,
          "maxItems": 6,
          "uniqueItems": true,
          "items": {
            "$ref": "#/components/schemas/SlotPosition"
          }
        }
      }
    },
    "GarmentCategory": {
      "type": "string",
      "enum": [
        "top",
        "bottom",
        "outerwear",
        "dress",
        "shoes",
        "accessory",
        "other"
      ]
    },
    "GarmentRecognitionInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "assetId"
      ],
      "properties": {
        "assetId": {
          "$ref": "#/components/schemas/Id"
        }
      }
    },
    "GarmentText": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "Id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "ImageContentType": {
      "type": "string",
      "enum": [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "image/heif"
      ]
    },
    "ImageUploadInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "contentType",
        "sizeBytes",
        "sourceType"
      ],
      "properties": {
        "contentType": {
          "$ref": "#/components/schemas/ImageContentType"
        },
        "sizeBytes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 15728640
        },
        "fileName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "sourceType": {
          "type": "string",
          "enum": [
            "wardrobe_photo",
            "candidate_screenshot"
          ]
        }
      }
    },
    "InvalidateQuoteInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "status",
        "reason"
      ],
      "properties": {
        "status": {
          "type": "string",
          "const": "invalid"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300
        }
      }
    },
    "LoginInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "email",
        "password"
      ],
      "properties": {
        "email": {
          "$ref": "#/components/schemas/Email"
        },
        "password": {
          "type": "string",
          "format": "password",
          "minLength": 1,
          "maxLength": 128
        }
      }
    },
    "ManualConditions": {
      "type": "array",
      "maxItems": 8,
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 60
      }
    },
    "Measurement": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "dimension",
        "value",
        "unit",
        "basis",
        "form"
      ],
      "properties": {
        "dimension": {
          "$ref": "#/components/schemas/MeasurementDimension"
        },
        "value": {
          "type": "number",
          "exclusiveMinimum": 0
        },
        "unit": {
          "type": "string",
          "enum": [
            "mm",
            "cm",
            "in"
          ]
        },
        "basis": {
          "type": "string",
          "enum": [
            "garment",
            "body",
            "unknown"
          ]
        },
        "form": {
          "type": "string",
          "enum": [
            "length",
            "circumference",
            "flat_width"
          ]
        }
      }
    },
    "MeasurementDimension": {
      "type": "string",
      "enum": [
        "chest",
        "shoulder",
        "waist",
        "hip",
        "sleeve_length",
        "body_length",
        "inseam",
        "foot_length"
      ]
    },
    "Measurements": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "items"
      ],
      "properties": {
        "items": {
          "type": "array",
          "maxItems": 24,
          "items": {
            "$ref": "#/components/schemas/Measurement"
          }
        }
      }
    },
    "NullableGarmentText": {
      "type": [
        "string",
        "null"
      ],
      "minLength": 1,
      "maxLength": 80
    },
    "Occasion": {
      "type": "string",
      "minLength": 1,
      "maxLength": 60
    },
    "OutfitSlotInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "position",
        "source",
        "locked"
      ],
      "properties": {
        "position": {
          "$ref": "#/components/schemas/SlotPosition"
        },
        "source": {
          "$ref": "#/components/schemas/SlotSource"
        },
        "locked": {
          "type": "boolean"
        }
      }
    },
    "OutfitSuggestionInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "occasion",
        "manualConditions"
      ],
      "dependentRequired": {
        "replacePosition": [
          "slots"
        ]
      },
      "properties": {
        "useAI": {
          "type": "boolean"
        },
        "occasion": {
          "$ref": "#/components/schemas/Occasion"
        },
        "manualConditions": {
          "$ref": "#/components/schemas/ManualConditions"
        },
        "slots": {
          "type": "array",
          "maxItems": 6,
          "items": {
            "$ref": "#/components/schemas/OutfitSlotInput"
          }
        },
        "replacePosition": {
          "$ref": "#/components/schemas/SlotPosition"
        }
      }
    },
    "OutfitVersion": {
      "type": "integer",
      "minimum": 1
    },
    "OwnSlotSource": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "itemId"
      ],
      "properties": {
        "type": {
          "type": "string",
          "const": "wardrobe"
        },
        "itemId": {
          "$ref": "#/components/schemas/Id"
        }
      }
    },
    "PriceComparisonInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "variantId"
      ],
      "properties": {
        "variantId": {
          "$ref": "#/components/schemas/Id"
        },
        "couponMode": {
          "$ref": "#/components/schemas/CouponMode"
        }
      }
    },
    "RefreshInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "refreshToken"
      ],
      "properties": {
        "refreshToken": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "RegisterInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "email",
        "password"
      ],
      "properties": {
        "email": {
          "$ref": "#/components/schemas/Email"
        },
        "password": {
          "type": "string",
          "format": "password",
          "minLength": 8,
          "maxLength": 128
        },
        "displayName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        }
      }
    },
    "SaveOutfitInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "occasion",
        "manualConditions",
        "slots"
      ],
      "properties": {
        "occasion": {
          "$ref": "#/components/schemas/Occasion"
        },
        "manualConditions": {
          "$ref": "#/components/schemas/ManualConditions"
        },
        "slots": {
          "type": "array",
          "minItems": 1,
          "maxItems": 6,
          "items": {
            "$ref": "#/components/schemas/OutfitSlotInput"
          }
        }
      }
    },
    "SignImageReadsInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "assetIds"
      ],
      "properties": {
        "assetIds": {
          "type": "array",
          "minItems": 1,
          "maxItems": 50,
          "uniqueItems": true,
          "items": {
            "$ref": "#/components/schemas/Id"
          }
        }
      }
    },
    "SizeComparisonInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "itemId",
        "variantId"
      ],
      "properties": {
        "itemId": {
          "$ref": "#/components/schemas/Id"
        },
        "variantId": {
          "$ref": "#/components/schemas/Id"
        }
      }
    },
    "SlotPosition": {
      "type": "string",
      "enum": [
        "top",
        "bottom",
        "outerwear",
        "dress",
        "shoes",
        "accessory"
      ]
    },
    "SlotSource": {
      "oneOf": [
        {
          "$ref": "#/components/schemas/OwnSlotSource"
        },
        {
          "$ref": "#/components/schemas/CandidateSlotSource"
        }
      ],
      "discriminator": {
        "propertyName": "type",
        "mapping": {
          "wardrobe": "#/components/schemas/OwnSlotSource",
          "candidate": "#/components/schemas/CandidateSlotSource"
        }
      }
    },
    "StylingConditionsInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "text"
      ],
      "properties": {
        "text": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300
        }
      }
    },
    "TagList": {
      "type": "array",
      "maxItems": 10,
      "uniqueItems": true,
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 32
      }
    },
    "UpdateCandidateInput": {
      "allOf": [
        {
          "$ref": "#/components/schemas/CandidateInputFields"
        },
        {
          "minProperties": 1
        }
      ]
    },
    "UpdateSlotInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "version"
      ],
      "allOf": [
        {
          "anyOf": [
            {
              "required": [
                "source"
              ]
            },
            {
              "required": [
                "locked"
              ]
            }
          ]
        }
      ],
      "properties": {
        "version": {
          "$ref": "#/components/schemas/OutfitVersion"
        },
        "source": {
          "$ref": "#/components/schemas/SlotSource"
        },
        "locked": {
          "type": "boolean"
        }
      }
    },
    "UpdateWardrobeItemInput": {
      "type": "object",
      "additionalProperties": false,
      "minProperties": 1,
      "properties": {
        "primaryAssetId": {
          "anyOf": [
            {
              "$ref": "#/components/schemas/Id"
            },
            {
              "type": "null"
            }
          ]
        },
        "title": {
          "$ref": "#/components/schemas/GarmentText"
        },
        "category": {
          "$ref": "#/components/schemas/GarmentCategory"
        },
        "brand": {
          "$ref": "#/components/schemas/NullableGarmentText"
        },
        "color": {
          "$ref": "#/components/schemas/NullableGarmentText"
        },
        "size": {
          "$ref": "#/components/schemas/NullableGarmentText"
        },
        "sceneTags": {
          "$ref": "#/components/schemas/TagList"
        },
        "notes": {
          "type": [
            "string",
            "null"
          ],
          "maxLength": 500
        },
        "status": {
          "$ref": "#/components/schemas/WardrobeStatus"
        },
        "wearability": {
          "$ref": "#/components/schemas/EditableWearability"
        }
      }
    },
    "WardrobeStatus": {
      "type": "string",
      "enum": [
        "active",
        "archived"
      ]
    },
    "Wearability": {
      "type": "string",
      "enum": [
        "wearable",
        "unavailable",
        "returned"
      ]
    }
  },
  "operations": [
    {
      "operation": "register",
      "method": "POST",
      "path": "/auth/register",
      "role": "public",
      "status": 201,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/RegisterInput"
      }
    },
    {
      "operation": "login",
      "method": "POST",
      "path": "/auth/login",
      "role": "public",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/LoginInput"
      }
    },
    {
      "operation": "refreshSession",
      "method": "POST",
      "path": "/auth/refresh",
      "role": "public",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/RefreshInput"
      }
    },
    {
      "operation": "logout",
      "method": "POST",
      "path": "/auth/logout",
      "role": "authenticated",
      "status": 200,
      "parameters": [],
      "bodySchema": null
    },
    {
      "operation": "getMe",
      "method": "GET",
      "path": "/users/me",
      "role": "authenticated",
      "status": 200,
      "parameters": [],
      "bodySchema": null
    },
    {
      "operation": "listPublicExamples",
      "method": "GET",
      "path": "/public/examples",
      "role": "public",
      "status": 200,
      "parameters": [],
      "bodySchema": null
    },
    {
      "operation": "createImageUpload",
      "method": "POST",
      "path": "/assets/images/upload-url",
      "role": "member",
      "status": 201,
      "parameters": [
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/ImageUploadInput"
      }
    },
    {
      "operation": "completeImageUpload",
      "method": "POST",
      "path": "/assets/images/{assetId}/complete",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "assetId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "signImageReads",
      "method": "POST",
      "path": "/assets/images/signed-urls",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/SignImageReadsInput"
      }
    },
    {
      "operation": "recognizeGarment",
      "method": "POST",
      "path": "/wardrobe/recognitions",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/GarmentRecognitionInput"
      }
    },
    {
      "operation": "listWardrobeItems",
      "method": "GET",
      "path": "/wardrobe/items",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "limit",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50,
            "default": 20
          }
        },
        {
          "name": "offset",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          }
        },
        {
          "name": "category",
          "in": "query",
          "required": false,
          "schema": {
            "$ref": "#/components/schemas/GarmentCategory"
          }
        },
        {
          "name": "wearability",
          "in": "query",
          "required": false,
          "schema": {
            "$ref": "#/components/schemas/Wearability"
          }
        },
        {
          "name": "status",
          "in": "query",
          "required": false,
          "schema": {
            "$ref": "#/components/schemas/WardrobeStatus"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "createWardrobeItem",
      "method": "POST",
      "path": "/wardrobe/items",
      "role": "member",
      "status": 201,
      "parameters": [
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/CreateWardrobeItemInput"
      }
    },
    {
      "operation": "getWardrobeItem",
      "method": "GET",
      "path": "/wardrobe/items/{itemId}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "itemId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "updateWardrobeItem",
      "method": "PATCH",
      "path": "/wardrobe/items/{itemId}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "itemId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/UpdateWardrobeItemInput"
      }
    },
    {
      "operation": "getWardrobeMeasurements",
      "method": "GET",
      "path": "/wardrobe/items/{itemId}/measurements",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "itemId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "putWardrobeMeasurements",
      "method": "PUT",
      "path": "/wardrobe/items/{itemId}/measurements",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "itemId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/Measurements"
      }
    },
    {
      "operation": "stylingAdvice",
      "method": "POST",
      "path": "/outfits/advice",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/AdviceInput"
      }
    },
    {
      "operation": "discoverProducts",
      "method": "GET",
      "path": "/catalog/discover",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "keyword",
          "in": "query",
          "required": true,
          "schema": {
            "type": "string",
            "minLength": 1,
            "maxLength": 50
          }
        },
        {
          "name": "limit",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50,
            "default": 20
          }
        },
        {
          "name": "offset",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "getTryOnCapability",
      "method": "GET",
      "path": "/outfits/try-on/capability",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": null
    },
    {
      "operation": "parseStylingConditions",
      "method": "POST",
      "path": "/outfits/conditions",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/StylingConditionsInput"
      }
    },
    {
      "operation": "suggestOutfit",
      "method": "POST",
      "path": "/outfits/suggestions",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/OutfitSuggestionInput"
      }
    },
    {
      "operation": "listOutfits",
      "method": "GET",
      "path": "/outfits",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "limit",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50,
            "default": 20
          }
        },
        {
          "name": "offset",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "saveOutfit",
      "method": "POST",
      "path": "/outfits",
      "role": "member",
      "status": 201,
      "parameters": [
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/SaveOutfitInput"
      }
    },
    {
      "operation": "getOutfit",
      "method": "GET",
      "path": "/outfits/{outfitId}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "outfitId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "updateOutfitSlot",
      "method": "PATCH",
      "path": "/outfits/{outfitId}/slots/{position}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "outfitId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        },
        {
          "name": "position",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/SlotPosition"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/UpdateSlotInput"
      }
    },
    {
      "operation": "submitAdvisorTurn",
      "method": "POST",
      "path": "/advisor-turns",
      "role": "member",
      "status": 201,
      "parameters": [
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/AdvisorTurnInput"
      }
    },
    {
      "operation": "getAdvisorSnapshot",
      "method": "GET",
      "path": "/advisor-snapshots/{snapshotId}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "snapshotId",
          "in": "path",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "listCandidates",
      "method": "GET",
      "path": "/purchase-candidates",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "limit",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50,
            "default": 20
          }
        },
        {
          "name": "offset",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          }
        },
        {
          "name": "state",
          "in": "query",
          "required": false,
          "schema": {
            "$ref": "#/components/schemas/CandidateState"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "createCandidate",
      "method": "POST",
      "path": "/purchase-candidates",
      "role": "member",
      "status": 201,
      "parameters": [
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/CreateCandidateInput"
      }
    },
    {
      "operation": "getCandidate",
      "method": "GET",
      "path": "/purchase-candidates/{candidateId}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "candidateId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "updateCandidate",
      "method": "PATCH",
      "path": "/purchase-candidates/{candidateId}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "candidateId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/UpdateCandidateInput"
      }
    },
    {
      "operation": "findProductsByStyleCode",
      "method": "GET",
      "path": "/catalog/products",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "match",
          "in": "query",
          "required": false,
          "schema": {
            "type": "string",
            "enum": [
              "keywords"
            ]
          }
        },
        {
          "name": "styleCode",
          "in": "query",
          "required": true,
          "schema": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          }
        },
        {
          "name": "brand",
          "in": "query",
          "required": false,
          "schema": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          }
        },
        {
          "name": "limit",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50,
            "default": 20
          }
        },
        {
          "name": "offset",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "getProduct",
      "method": "GET",
      "path": "/catalog/products/{productId}",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "productId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "compareSizes",
      "method": "POST",
      "path": "/size-comparisons",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/SizeComparisonInput"
      }
    },
    {
      "operation": "comparePrices",
      "method": "POST",
      "path": "/price-comparisons",
      "role": "member",
      "status": 200,
      "parameters": [],
      "bodySchema": {
        "$ref": "#/components/schemas/PriceComparisonInput"
      }
    },
    {
      "operation": "getQuoteForMaintenance",
      "method": "GET",
      "path": "/price-quotes/{quoteId}",
      "role": "quote_maintainer",
      "status": 200,
      "parameters": [
        {
          "name": "quoteId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "invalidateQuote",
      "method": "PATCH",
      "path": "/price-quotes/{quoteId}/status",
      "role": "quote_maintainer",
      "status": 200,
      "parameters": [
        {
          "name": "quoteId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        },
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/InvalidateQuoteInput"
      }
    },
    {
      "operation": "markCandidatePurchased",
      "method": "POST",
      "path": "/purchase-candidates/{candidateId}/mark-purchased",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "candidateId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        },
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "keepCandidate",
      "method": "POST",
      "path": "/purchase-candidates/{candidateId}/keep",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "candidateId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        },
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "returnCandidate",
      "method": "POST",
      "path": "/purchase-candidates/{candidateId}/return",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "candidateId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        },
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "listOutfitFeedback",
      "method": "GET",
      "path": "/outfits/{outfitId}/feedback",
      "role": "member",
      "status": 200,
      "parameters": [
        {
          "name": "outfitId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        },
        {
          "name": "limit",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50,
            "default": 20
          }
        },
        {
          "name": "offset",
          "in": "query",
          "required": false,
          "schema": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          }
        }
      ],
      "bodySchema": null
    },
    {
      "operation": "createOutfitFeedback",
      "method": "POST",
      "path": "/outfits/{outfitId}/feedback",
      "role": "member",
      "status": 201,
      "parameters": [
        {
          "name": "outfitId",
          "in": "path",
          "required": true,
          "schema": {
            "$ref": "#/components/schemas/Id"
          }
        },
        {
          "name": "Idempotency-Key",
          "in": "header",
          "required": true,
          "schema": {
            "type": "string",
            "format": "uuid"
          }
        }
      ],
      "bodySchema": {
        "$ref": "#/components/schemas/FeedbackInput"
      }
    }
  ]
} as const;
