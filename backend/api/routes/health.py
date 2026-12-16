# backend/api/routes/health.py

from fastapi import APIRouter, Depends, Request, Response

from agents.recovery_agent import FailureRecoveryAgent
from api.dependencies import get_pipeline, get_recovery_agent, require_admin
from api.schemas import EvaluateResponse, HealthCheckItem, SystemHealthResponse
from core.app_logger import get_logger
from core.orchestrator import RequestPipeline

# Admin only (Day 77): the checks reveal internals. The unauthenticated
# liveness probe for load balancers is public_router's /healthz below.
router = APIRouter(prefix="/system", tags=["system"], dependencies=[Depends(require_admin)])
public_router = APIRouter(tags=["system"])
logger = get_logger("api.health")


@public_router.get("/healthz")
async def liveness():
    """Process-is-up probe. Deliberately reveals nothing about the system."""
    return {"status": "ok"}


@public_router.get("/readyz")
def readiness(request: Request, response: Response):
    """
    Can this process do its job? Unlike /healthz (the process is up), this checks what every request
    needs: the database and Redis. It names which check failed and never why, because the reason can
    hold addresses. The AI model is deliberately NOT checked: it is advisory, and its absence must not
    take the service out of rotation. Plain `def`, because the checks do blocking I/O.
    """
    checks = getattr(request.app.state, "readiness_checks", None) or {}
    failing = []
    for name, check in checks.items():
        try:
            check()
        except Exception:
            logger.warning("readiness check %r failed", name, exc_info=True)
            failing.append(name)
    if failing:
        response.status_code = 503
    return {"ready": not failing, "failing": failing}


def _checks(data: dict) -> list[HealthCheckItem]:
    return [
        HealthCheckItem(name=r.check_name, healthy=r.healthy, detail=r.detail)
        for r in data["check_results"]
    ]


@router.get("/health", response_model=SystemHealthResponse)
async def get_health(
    agent: FailureRecoveryAgent = Depends(get_recovery_agent),
    pipeline: RequestPipeline = Depends(get_pipeline),
):
    """
    READ-ONLY. Runs every health check and reports the current
    RecoveryFSM state, but never drives a transition - a GET should
    be safe to poll or retry.
    """
    data = agent.process({}).data
    return SystemHealthResponse(
        system_state=pipeline.recovery_fsm.state.value,
        safe_mode=pipeline.recovery_fsm.is_safe_mode(),
        overall_healthy=data["overall_healthy"],
        checks=_checks(data),
        unhealthy_checks=data["unhealthy_checks"],
    )


@router.post("/health/evaluate", response_model=EvaluateResponse)
async def evaluate_health(
    agent: FailureRecoveryAgent = Depends(get_recovery_agent),
    pipeline: RequestPipeline = Depends(get_pipeline),
):
    """
    Runs the checks AND drives RecoveryFSM (NORMAL -> DEGRADED ->
    SAFE_MODE etc.) via FailureRecoveryAgent.evaluate_and_transition().
    This changes system state, so it is a POST. Unauthenticated until
    Days 76-77 add JWT + RBAC - it should become admin-only then.
    """
    data = agent.evaluate_and_transition().data
    if data["fsm_transitioned"]:
        pipeline.announce_system_change()
    return EvaluateResponse(
        system_state=data["fsm_state"],
        safe_mode=pipeline.recovery_fsm.is_safe_mode(),
        overall_healthy=data["overall_healthy"],
        checks=_checks(data),
        unhealthy_checks=data["unhealthy_checks"],
        fsm_transitioned=data["fsm_transitioned"],
        critical_failure_detected=data["critical_failure_detected"],
    )
