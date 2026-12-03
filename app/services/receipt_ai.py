"""Čekio nuotraukos atpažinimas su AI.

Nuotrauka siunčiama AI modeliui, kuris grąžina struktūrizuotą JSON:
parduotuvę, datą, sumą ir produktų sąrašą su kategorija bei sprendimu,
ar išlaida reikalinga.

Tiekėjas pasirenkamas .env faile:
  AI_PROVIDER=gemini  (numatytasis, turi nemokamą planą, reikia GEMINI_API_KEY)
  AI_PROVIDER=claude  (mokamas, reikia ANTHROPIC_API_KEY)
"""

import base64
import os
from datetime import date
from typing import Literal

import anthropic
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel, Field, ValidationError

DEFAULT_PROVIDER = "gemini"
# Modelį galima pakeisti per .env (GEMINI_MODEL arba CLAUDE_MODEL),
# jei numatytasis modelis prastai skaitys čekius.
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash"
DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5"

SUPPORTED_MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}

CATEGORIES = [
    "Maistas",
    "Gėrimai",
    "Alkoholis ir tabakas",
    "Saldumynai ir užkandžiai",
    "Buitis ir higiena",
    "Sveikata",
    "Transportas",
    "Restoranai ir kavinės",
    "Drabužiai",
    "Elektronika",
    "Pramogos",
    "Kita",
]

SYSTEM_PROMPT = f"""Tu skaitai pirkimo čekių nuotraukas (dažniausiai iš Lietuvos parduotuvių ir restoranų) ir ištrauki duomenis.

Taisyklės:
- Ištrauk kiekvieną pirktą prekę ar patiekalą kaip atskirą eilutę. Nuolaidas pritaikyk tai prekei, kuriai jos priklauso, o ne kaip atskiras eilutes.
- Prekių pavadinimus rašyk suprantamai lietuviškai, išskleisk čekio santrumpas, kai jas aišku (pvz. "PIEN. 2,5% 1L" -> "Pienas 2,5% 1 l").
- total_price yra galutinė eilutės kaina su nuolaida, eurais.
- category pasirink iš šio sąrašo: {", ".join(CATEGORIES)}.
- is_necessary: true, jei tai būtina išlaida (pagrindinis maistas, higiena, vaistai, buitinės prekės, kelionė į darbą). false, jei tai nebūtina (saldumynai, traškučiai, alkoholis, tabakas, energetiniai gėrimai, valgymas restorane ar kavinėje, impulsyvūs pirkiniai). Abejodamas rinkis pagal tai, ar žmogus be šios prekės galėtų apsieiti.
- Užstatas už tarą (pvz. "Užstatas 0,10") lieka atskira eilute, bet jam priskirk tą pačią category ir is_necessary kaip prekei, už kurios tarą jis imamas (dažniausiai eilutė virš jo).
- reason: trumpas paaiškinimas lietuviškai, kodėl taip nusprendei (iki 15 žodžių).
- purchase_date formatu YYYY-MM-DD, arba null, jei datos nematyti.
- total: galutinė čekio suma, kurią sumokėjo pirkėjas.
- Jei nuotraukoje nėra čekio arba jo neįmanoma perskaityti, grąžink is_receipt=false ir tuščią items sąrašą.
"""


class ExtractedItem(BaseModel):
    name: str
    quantity: float = Field(description="Kiekis arba svoris; 1, jei nenurodyta")
    total_price: float
    category: Literal[*CATEGORIES]
    is_necessary: bool
    reason: str


class ReceiptExtraction(BaseModel):
    is_receipt: bool
    store_name: str
    purchase_date: date | None
    total: float
    currency: str = Field(description="ISO valiutos kodas, pvz. EUR")
    items: list[ExtractedItem]


class ReceiptAIError(Exception):
    """AI nepavyko apdoroti čekio."""


class NotAReceiptError(ReceiptAIError):
    """Nuotraukoje nerastas čekis."""


def build_system_prompt(corrections: list) -> str:
    """Vartotojo pataisymai (ReceiptItem su user_corrected=True) tampa pavyzdžiais."""
    if not corrections:
        return SYSTEM_PROMPT

    lines = [
        f'- "{c.name}": category={c.category}, is_necessary={str(c.is_necessary).lower()}'
        for c in corrections
    ]
    return (
        SYSTEM_PROMPT
        + "\nVartotojas anksčiau pats pataisė šiuos sprendimus. "
        "Panašioms prekėms elkis taip pat, net jei tai prieštarauja taisyklėms aukščiau:\n"
        + "\n".join(lines)
        + "\n"
    )


def extract_receipt(
    image_bytes: bytes, media_type: str, corrections: list = ()
) -> ReceiptExtraction:
    system_prompt = build_system_prompt(corrections)
    provider = os.getenv("AI_PROVIDER", DEFAULT_PROVIDER).strip().lower()

    if provider == "gemini":
        extraction = _extract_with_gemini(image_bytes, media_type, system_prompt)
    elif provider == "claude":
        extraction = _extract_with_claude(image_bytes, media_type, system_prompt)
    else:
        raise ReceiptAIError(f"Nežinomas AI_PROVIDER: {provider}")

    if not extraction.is_receipt:
        raise NotAReceiptError("Nuotraukoje nerastas čekis")

    return extraction


def _extract_with_gemini(
    image_bytes: bytes, media_type: str, system_prompt: str
) -> ReceiptExtraction:
    # genai.Client() pats nuskaito GEMINI_API_KEY iš aplinkos
    client = genai.Client()

    try:
        response = client.models.generate_content(
            model=os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL),
            contents=[
                genai_types.Part.from_bytes(data=image_bytes, mime_type=media_type),
                "Ištrauk šio čekio duomenis.",
            ],
            config=genai_types.GenerateContentConfig(
                system_instruction=system_prompt,
                response_mime_type="application/json",
                response_json_schema=ReceiptExtraction.model_json_schema(),
            ),
        )
    except genai_errors.APIError as e:
        raise ReceiptAIError(f"AI paslaugos klaida ({e.code})") from e
    except Exception as e:  # tinklo klaidos ir pan.
        raise ReceiptAIError("Nepavyko prisijungti prie AI paslaugos") from e

    if not response.text:
        raise ReceiptAIError("AI grąžino tuščią atsakymą")

    try:
        return ReceiptExtraction.model_validate_json(response.text)
    except ValidationError as e:
        raise ReceiptAIError("AI grąžino netinkamą atsakymą") from e


def _extract_with_claude(
    image_bytes: bytes, media_type: str, system_prompt: str
) -> ReceiptExtraction:
    client = anthropic.Anthropic()
    image_data = base64.standard_b64encode(image_bytes).decode("utf-8")

    try:
        response = client.messages.parse(
            model=os.getenv("CLAUDE_MODEL", DEFAULT_CLAUDE_MODEL),
            max_tokens=16000,
            system=system_prompt,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": media_type,
                                "data": image_data,
                            },
                        },
                        {"type": "text", "text": "Ištrauk šio čekio duomenis."},
                    ],
                }
            ],
            output_format=ReceiptExtraction,
        )
    except anthropic.APIConnectionError as e:
        raise ReceiptAIError("Nepavyko prisijungti prie AI paslaugos") from e
    except anthropic.APIStatusError as e:
        raise ReceiptAIError(f"AI paslaugos klaida ({e.status_code})") from e

    if response.stop_reason == "refusal":
        raise ReceiptAIError("AI atsisakė apdoroti šią nuotrauką")
    if response.stop_reason == "max_tokens":
        raise ReceiptAIError("Čekis per ilgas, AI atsakymas nutrūko")

    if response.parsed_output is None:
        raise ReceiptAIError("AI grąžino netinkamą atsakymą")

    return response.parsed_output
