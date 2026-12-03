from fastapi import Depends, FastAPI

from app.routers.incomes import router as incomes_router
from app.routers.products import router as products_router
from app.routers.receipts import router as receipts_router
from app.security import require_api_key

app = FastAPI(dependencies=[Depends(require_api_key)])

app.include_router(products_router)
app.include_router(receipts_router)
app.include_router(incomes_router)
