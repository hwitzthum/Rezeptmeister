"""
Der Gemini-Client muss die API-Version v1beta verwenden.

Seit google-genai 3.0 ist v1 der Standard; die Preview-Modelle für Embeddings
und OCR existieren nur unter v1beta. Die Live-Tests laufen in der CI nicht,
darum sichert dieser Test die Einstellung ohne Netzwerkzugriff ab.
"""

from app.services._utils import get_gemini_client


def test_client_uses_v1beta():
    client = get_gemini_client("test-key")
    assert client._api_client._http_options.api_version == "v1beta"
