#!/bin/bash
# Simple wrapper to manage mail.me.in email accounts
# Usage:
#   ./manage-users.sh add shravan mypassword123
#   ./manage-users.sh del shravan
#   ./manage-users.sh list

ACTION=$1
USER=$2
PASS=$3
DOMAIN="mail.me.in"

case $ACTION in
  add)
    if [ -z "$USER" ] || [ -z "$PASS" ]; then
      echo "Usage: ./manage-users.sh add <username> <password>"
      exit 1
    fi
    docker exec mailserver setup email add "${USER}@${DOMAIN}" "$PASS"
    echo "Created: ${USER}@${DOMAIN}"
    ;;
  del)
    docker exec mailserver setup email del "${USER}@${DOMAIN}"
    echo "Deleted: ${USER}@${DOMAIN}"
    ;;
  list)
    docker exec mailserver setup email list
    ;;
  *)
    echo "Usage: ./manage-users.sh [add|del|list] <username> <password>"
    ;;
esac
