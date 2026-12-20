/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { collection, onSnapshot, query, orderBy, writeBatch, doc, limit } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  Participant, Installment, CampExpense, PaymentHistory, CampEvent
} from '../types';

export function useConsolidatedData() {
  const [data, setData] = useState({
    participants: [] as Participant[],
    installments: [] as Installment[],
    campExpenses: [] as CampExpense[],
    campEvents: [] as CampEvent[],
    paymentHistory: [] as PaymentHistory[],
    loading: true,
    error: null as string | null
  });

  useEffect(() => {
    const unsubscribers: (() => void)[] = [];

    const collections = [
      { name: 'participants', key: 'participants', maxLimit: 500 },
      { name: 'installments', key: 'installments', maxLimit: 5000 },
      { name: 'camp_expenses', key: 'campExpenses', maxLimit: 200 },
      { name: 'camp_events', key: 'campEvents', maxLimit: 200 },
      { name: 'payment_history', key: 'paymentHistory', maxLimit: 1000 },
    ];

    const loadedCollections = new Set<string>();
    const totalCols = collections.length;

    collections.forEach((col) => {
      const q = query(
        collection(db, col.name),
        orderBy('timestamp', 'desc'),
        limit(col.maxLimit)
      );
      const unsub = onSnapshot(q, (snapshot) => {
        let docs = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));

        // Deduplicate installments if this is the installments collection
        if (col.key === 'installments') {
          const rawInstallments = docs as Installment[];
          const map = new Map<string, Installment>();
          const duplicateIds: string[] = [];

          rawInstallments.forEach(inst => {
            const key = `${inst.participantId}_${inst.month}`;
            if (map.has(key)) {
              const existing = map.get(key)!;
              const existingIsPaid = existing.isPaid || (existing.paidAmount || 0) > 0;
              const currentIsPaid = inst.isPaid || (inst.paidAmount || 0) > 0;

              if (currentIsPaid && !existingIsPaid) {
                duplicateIds.push(existing.id);
                map.set(key, inst);
              } else {
                duplicateIds.push(inst.id);
              }
            } else {
              map.set(key, inst);
            }
          });

          docs = Array.from(map.values());

          if (duplicateIds.length > 0) {
            setTimeout(async () => {
              try {
                const batch = writeBatch(db);
                duplicateIds.forEach(dupId => {
                  batch.delete(doc(db, 'installments', dupId));
                });
                await batch.commit();
              } catch (err) {
                console.error("Error cleaning up duplicate installments:", err);
              }
            }, 1000);
          }
        }

        // Deduplicate identical camp_expenses records created by past concurrent seeding
        if (col.key === 'campExpenses') {
          const rawExpenses = docs as CampExpense[];
          const map = new Map<string, CampExpense>();
          const duplicateIds: string[] = [];

          rawExpenses.forEach(exp => {
            const key = `${exp.installmentNumber}_${exp.dueDate}_${exp.amount}`;
            if (map.has(key)) {
              const existing = map.get(key)!;
              if (exp.isPaid && !existing.isPaid) {
                duplicateIds.push(existing.id);
                map.set(key, exp);
              } else {
                duplicateIds.push(exp.id);
              }
            } else {
              map.set(key, exp);
            }
          });

          docs = Array.from(map.values());

          if (duplicateIds.length > 0) {
            setTimeout(async () => {
              try {
                const batch = writeBatch(db);
                duplicateIds.forEach(dupId => {
                  batch.delete(doc(db, 'camp_expenses', dupId));
                });
                await batch.commit();
              } catch (err) {
                console.error("Error cleaning up duplicate camp expenses:", err);
              }
            }, 1000);
          }
        }

        loadedCollections.add(col.key);

        setData(prev => ({
          ...prev,
          [col.key]: docs,
          loading: loadedCollections.size < totalCols,
          error: null
        }));
      }, (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, col.name);
        } catch (err) {
          setData(prev => ({
            ...prev,
            loading: false,
            error: err instanceof Error ? err.message : error.message
          }));
        }
      });
      unsubscribers.push(unsub);
    });

    return () => unsubscribers.forEach(unsub => unsub());
  }, []);

  return data;
}
