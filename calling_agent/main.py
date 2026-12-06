"""Optional server-to-server voice dispatch. Never exposed directly to the PWA."""
import hmac
import os
from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel, Field
from typing import List
from starlette.concurrency import run_in_threadpool
from caller import initiate_emergency_call

app = FastAPI()

class SOSRequest(BaseModel):
    username: str = Field(max_length=80)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    emergency_contacts: List[str] = Field(min_length=1, max_length=5)

@app.get('/')
def read_root():
    return {'message': 'GeoGuard optional voice service'}

@app.post('/api/v1/sos_call', status_code=202)
async def handle_sos_call(request: SOSRequest, x_service_key: str = Header(default='')):
    secret = os.getenv('CALLING_AGENT_SECRET', '')
    if not secret or not hmac.compare_digest(secret, x_service_key):
        raise HTTPException(status_code=403, detail='Server authentication required')
    if os.getenv('VOICE_DISPATCH_ENABLED') != 'true' or not os.getenv('BLAND_API_KEY'):
        raise HTTPException(status_code=503, detail='Voice dispatch is disabled or not configured')
    import re
    phone = request.emergency_contacts[0]
    if not re.fullmatch(r'\+[1-9]\d{7,14}', phone):
        raise HTTPException(status_code=400, detail='Use an international contact number')
    call_id = await run_in_threadpool(initiate_emergency_call, request.username, phone, request.latitude, request.longitude)
    if not call_id:
        raise HTTPException(status_code=502, detail='Voice provider did not acknowledge the request')
    return {'status': 'accepted', 'call_id': call_id, 'delivery_confirmed': False}
