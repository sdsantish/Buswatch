#!/bin/bash

# Docker Configuration Validator
# Verifies Dockerfiles, docker-compose.yml, and configurations

set -e

echo "🐳 Buswatch Docker Validation Script"
echo "======================================"

ERRORS=0
WARNINGS=0

# Color output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

check_file() {
  local file=$1
  local desc=$2
  
  if [ -f "$file" ]; then
    echo -e "${GREEN}✓${NC} Found: $desc ($file)"
    return 0
  else
    echo -e "${RED}✗${NC} Missing: $desc ($file)"
    ((ERRORS++))
    return 1
  fi
}

check_syntax_json() {
  local file=$1
  local desc=$2
  
  if [ -f "$file" ]; then
    if jq empty "$file" 2>/dev/null; then
      echo -e "${GREEN}✓${NC} Valid JSON: $desc"
      return 0
    else
      echo -e "${RED}✗${NC} Invalid JSON: $desc"
      jq . "$file" 2>&1 | head -5
      ((ERRORS++))
      return 1
    fi
  else
    echo -e "${YELLOW}⚠${NC} Not found: $desc"
    ((WARNINGS++))
    return 1
  fi
}

check_syntax_yaml() {
  local file=$1
  local desc=$2
  
  if [ -f "$file" ]; then
    if command -v yq &> /dev/null; then
      if yq eval '.' "$file" > /dev/null 2>&1; then
        echo -e "${GREEN}✓${NC} Valid YAML: $desc"
        return 0
      else
        echo -e "${RED}✗${NC} Invalid YAML: $desc"
        ((ERRORS++))
        return 1
      fi
    else
      echo -e "${YELLOW}⚠${NC} yq not installed, skipping YAML validation: $desc"
      ((WARNINGS++))
      return 2
    fi
  else
    echo -e "${RED}✗${NC} Missing: $desc"
    ((ERRORS++))
    return 1
  fi
}

echo ""
echo "1️⃣  Checking Dockerfiles..."
echo "======================================"
check_file "docker/Dockerfile.backend" "Backend Dockerfile"
check_file "docker/Dockerfile.frontend" "Frontend Dockerfile"
check_file "docker-entrypoint.sh" "Entrypoint script"

echo ""
echo "2️⃣  Checking Docker Compose..."
echo "======================================"
check_file "docker-compose.yml" "docker-compose.yml"
check_syntax_yaml "docker-compose.yml" "docker-compose.yml YAML"

echo ""
echo "3️⃣  Checking Seed Configurations..."
echo "======================================"
check_file "docker/servicebus/Config.json" "Service Bus config"
check_file "docker/postgres/init.sql" "PostgreSQL init"
check_file ".env.docker.example" ".env.docker.example"

echo ""
echo "4️⃣  Checking Generated Runtime Files..."
echo "======================================"
check_file ".env.docker" ".env.docker (generated)"

echo ""
echo "5️⃣  Checking Package JSON..."
echo "======================================"
check_syntax_json "package.json" "package.json"
if grep -q "docker:up" package.json; then
  echo -e "${GREEN}✓${NC} Docker scripts defined in package.json"
else
  echo -e "${YELLOW}⚠${NC} Docker scripts not found in package.json"
  ((WARNINGS++))
fi

echo ""
echo "6️⃣  Dockerfile Structure Checks..."
echo "======================================"

# Check backend Dockerfile stages
if grep -q "FROM node:24-alpine as builder" docker/Dockerfile.backend; then
  echo -e "${GREEN}✓${NC} Backend: Builder stage found"
else
  echo -e "${RED}✗${NC} Backend: Builder stage missing"
  ((ERRORS++))
fi

if grep -q "RUN pnpm install" docker/Dockerfile.backend; then
  echo -e "${GREEN}✓${NC} Backend: pnpm install found"
else
  echo -e "${RED}✗${NC} Backend: pnpm install missing"
  ((ERRORS++))
fi

if grep -q "/docker-entrypoint.sh" docker/Dockerfile.backend; then
  echo -e "${GREEN}✓${NC} Backend: Entrypoint referenced"
else
  echo -e "${RED}✗${NC} Backend: Entrypoint not referenced"
  ((ERRORS++))
fi

# Check frontend Dockerfile
if grep -q "ARG APP_NAME" docker/Dockerfile.frontend; then
  echo -e "${GREEN}✓${NC} Frontend: ARG APP_NAME found (parametrizable)"
else
  echo -e "${RED}✗${NC} Frontend: ARG APP_NAME missing"
  ((ERRORS++))
fi

if grep -q "nginx:alpine" docker/Dockerfile.frontend; then
  echo -e "${GREEN}✓${NC} Frontend: nginx:alpine base found"
else
  echo -e "${RED}✗${NC} Frontend: nginx:alpine base missing"
  ((ERRORS++))
fi

echo ""
echo "7️⃣  Docker Compose Service Checks..."
echo "======================================"

SERVICES=("buswatch-azurite" "buswatch-mssql" "buswatch-service-bus" "buswatch-postgres" \
          "buswatch-backend" "buswatch-shell" "buswatch-mfe-service-bus" "buswatch-mfe-storage" \
          "buswatch-mfe-functions" "buswatch-mfe-telemetry" "buswatch-mfe-gateway" \
          "buswatch-mfe-vault" "buswatch-mfe-postgres" "buswatch-mfe-sandbox" "buswatch-mfe-infra")

for service in "${SERVICES[@]}"; do
  if grep -q "^  $service:" docker-compose.yml 2>/dev/null; then
    echo -e "${GREEN}✓${NC} Service defined: $service"
  else
    echo -e "${YELLOW}⚠${NC} Service not found: $service"
    ((WARNINGS++))
  fi
done

echo ""
echo "8️⃣  Entrypoint Script Checks..."
echo "======================================"

if grep -q "initialized.flag" docker-entrypoint.sh; then
  echo -e "${GREEN}✓${NC} Initialization check found"
else
  echo -e "${RED}✗${NC} Initialization check missing"
  ((ERRORS++))
fi

if grep -q "gateway.config.json" docker-entrypoint.sh; then
  echo -e "${GREEN}✓${NC} Auto-seed function found"
else
  echo -e "${RED}✗${NC} Auto-seed function missing"
  ((ERRORS++))
fi

echo ""
echo "======================================"
echo "📊 Summary"
echo "======================================"
echo -e "Errors:   ${RED}$ERRORS${NC}"
echo -e "Warnings: ${YELLOW}$WARNINGS${NC}"

if [ $ERRORS -eq 0 ]; then
  echo -e "${GREEN}✓ All checks passed!${NC}"
  exit 0
else
  echo -e "${RED}✗ $ERRORS error(s) found${NC}"
  exit 1
fi
