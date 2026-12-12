"""A stand-in Gemini client: no network, scripted answers, every request recorded."""

from __future__ import annotations

import json

from google.genai import errors, types

OBSERVATIONS = {"observations": [
    {"image": "after", "description": "A pale linear strip crosses the fields", "box_2d": [10, 10, 900, 900]},
]}


def _response(*parts):
    content = types.Content(role="model", parts=list(parts))
    return types.GenerateContentResponse(candidates=[types.Candidate(content=content)])


def text(value):
    return _response(types.Part(text=value if isinstance(value, str) else json.dumps(value)))


def calls(*names):
    return _response(*(
        types.Part(function_call=types.FunctionCall(id=f"id-{n}", name=n, args={}), thought_signature=b"\x01sig")
        for n in names
    ))


class FakeClient:
    def __init__(self, *, plan=(), narrative="Satellite evidence shows change.", claim=None,
                 observations=OBSERVATIONS, search_fails=True, down=False):
        self.plan, self.narrative, self.claim = list(plan), narrative, claim
        self.observations, self.search_fails, self.down = observations, search_fails, down
        self.requests = []
        self.models = self

    def generate_content(self, *, model, contents, config):
        self.requests.append((model, contents, config))
        if self.down:
            raise errors.ClientError(429, {"error": {"code": 429, "message": "quota exhausted"}})
        schema = config.response_schema.__name__ if config.response_schema else None
        if schema == "Extracted":
            return text(self.claim)
        if schema == "Observations":
            return text(self.observations)
        if schema == "Narrative":
            return text({"narrative": self.narrative})
        if config.tools and config.tools[0].google_search:
            if self.search_fails:
                raise errors.ClientError(429, {"error": {"code": 429, "message": "no search quota"}})
            web = types.GroundingChunkWeb(title="Tender notice", uri="https://example.org/tender")
            response = text("Found it.")
            response.candidates[0].grounding_metadata = types.GroundingMetadata(
                grounding_chunks=[types.GroundingChunk(web=web)])
            return response
        turn = sum(c.role == "model" for c in contents)
        return calls(*self.plan[turn]) if turn < len(self.plan) else text("DONE")
