package com.syswonder.roboguide.hub;

import org.json.JSONObject;
import org.junit.Test;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import roboguide.node.v0_4.RoboguideNode;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

public class PhoneNodeHumanTaskTest {

    private static void shutdownManager(PhoneNodeManager manager) {
        try {
            Field f = PhoneNodeManager.class.getDeclaredField("scheduler");
            f.setAccessible(true);
            ScheduledExecutorService exec = (ScheduledExecutorService) f.get(manager);
            if (exec != null) exec.shutdownNow();
        } catch (Exception ignored) {}
    }

    @Test
    public void buildNodeRegistrationAdvertisesFourValidCapabilitiesAndValidResources() {
        PhoneNodeJournal journal = PhoneNodeJournal.createInMemoryForTesting();
        PhoneNodeManager manager = new PhoneNodeManager(null, journal);
        try {
            RoboguideNode.NodeRegistration reg = manager.buildNodeRegistration();

            assertEquals(4, reg.getCapabilityProfilesCount());
            assertEquals("system.ping@v1", reg.getCapabilityProfiles(0).getContract());
            assertEquals("observation.acquire@v1", reg.getCapabilityProfiles(1).getContract());
            assertEquals("observation.patrol.verify-arrival@v1", reg.getCapabilityProfiles(2).getContract());
            assertEquals("human.assist@v1", reg.getCapabilityProfiles(3).getContract());

            Set<String> validCapabilityKinds = new HashSet<>(Arrays.asList("mobility", "transport", "compute", "observation"));
            for (RoboguideNode.CapabilityProfile prof : reg.getCapabilityProfilesList()) {
                assertTrue("Invalid CapabilityKind: " + prof.getKind(), validCapabilityKinds.contains(prof.getKind()));
            }

            Set<String> validResourceKinds = new HashSet<>(Arrays.asList("space", "compute", "time"));
            assertTrue(reg.getResourcesCount() >= 3);
            for (RoboguideNode.Resource res : reg.getResourcesList()) {
                assertTrue("Invalid ResourceKind: " + res.getKind(), validResourceKinds.contains(res.getKind()));
            }

            assertEquals(4, reg.getOperationSupportCount());
            assertEquals("verify-arrival", reg.getOperationSupport(2).getOperation().getName());
            assertEquals("assist", reg.getOperationSupport(3).getOperation().getName());
        } finally {
            shutdownManager(manager);
        }
    }

    @Test
    public void interactiveHumanTasksSupportEnqueueConfirmRejectAndCancel() throws Exception {
        PhoneNodeJournal journal = PhoneNodeJournal.createInMemoryForTesting();
        PhoneNodeManager manager = new PhoneNodeManager(null, journal);
        try {
            AtomicReference<PhoneNodeManager.PendingHumanTask> lastReceived = new AtomicReference<>();
            AtomicReference<String> lastResolvedPhase = new AtomicReference<>();
            AtomicInteger resolvedCount = new AtomicInteger(0);

            manager.setHumanTaskListener(new PhoneNodeManager.HumanTaskListener() {
                @Override
                public void onHumanTaskReceived(PhoneNodeManager.PendingHumanTask task) {
                    lastReceived.set(task);
                }

                @Override
                public void onHumanTaskResolved(String executionId, String phase) {
                    lastResolvedPhase.set(phase);
                    resolvedCount.incrementAndGet();
                }
            });

            // 1. Confirm human.assist@v1
            String assistExec = "exec-human-assist-1";
            String assistParams = "{\"node_id\":\"lite3-dog1\",\"target_region\":\"茶水间门口\",\"prompt\":\"请帮忙开门\"}";
            journal.atomicAdmitExecution(assistExec, "cmd-1", "sess-1", "human.assist@v1", assistParams);
            assertTrue(journal.atomicTransitionPhase(assistExec, "ACCEPTED", "STARTED", "Running"));
            manager.processExecution(assistExec, "human.assist@v1", assistParams);

            assertEquals(1, manager.getPendingHumanTasks().size());
            assertNotNull(lastReceived.get());
            assertEquals("assist", lastReceived.get().kind);
            assertEquals("lite3-dog1", lastReceived.get().relatedNodeId);
            assertEquals("茶水间门口", lastReceived.get().relatedRegion);

            JSONObject confirmRes = manager.respondHumanTaskSync(assistExec, "confirm", "已开门放行", false);
            assertTrue(confirmRes.getBoolean("ok"));
            assertEquals("COMPLETED", confirmRes.getString("phase"));
            assertEquals("COMPLETED", journal.getExecution(assistExec).phase);
            assertEquals("COMPLETED", lastResolvedPhase.get());
            assertEquals(0, manager.getPendingHumanTasks().size());

            // 2. Reject observation.patrol.verify-arrival@v1
            String verifyExec = "exec-verify-arrival-2";
            String verifyParams = "{\"predicate\":\"onsite-arrival/v0.1 entity-lite3-dog1\",\"node_id\":\"lite3-dog1\"}";
            journal.atomicAdmitExecution(verifyExec, "cmd-2", "sess-1", "observation.patrol.verify-arrival@v1", verifyParams);
            assertTrue(journal.atomicTransitionPhase(verifyExec, "ACCEPTED", "STARTED", "Running"));
            manager.processExecution(verifyExec, "observation.patrol.verify-arrival@v1", verifyParams);

            assertEquals("verify_arrival", lastReceived.get().kind);
            JSONObject rejectRes = manager.respondHumanTaskSync(verifyExec, "reject", "门口无人未停稳", false);
            assertTrue(rejectRes.getBoolean("ok"));
            assertEquals("FAILED", rejectRes.getString("phase"));
            assertEquals("FAILED", journal.getExecution(verifyExec).phase);
            assertEquals("FAILED", lastResolvedPhase.get());
            assertEquals(0, manager.getPendingHumanTasks().size());

            // 3. Cancel interactive observation.acquire@v1 cleanly clears pending queue
            String capExec = "exec-interactive-cap-3";
            journal.atomicAdmitExecution(capExec, "cmd-3", "sess-1", "observation.acquire@v1", "{}");
            assertTrue(journal.atomicTransitionPhase(capExec, "ACCEPTED", "STARTED", "Running"));
            manager.processExecution(capExec, "observation.acquire@v1", "{}");
            assertEquals(1, manager.getPendingHumanTasks().size());
            assertEquals("capture", lastReceived.get().kind);

            Method handleCancelMethod = PhoneNodeManager.class.getDeclaredMethod("handleCancel", RoboguideNode.Cancel.class);
            handleCancelMethod.setAccessible(true);
            handleCancelMethod.invoke(manager, RoboguideNode.Cancel.newBuilder()
                    .setExecutionId(capExec)
                    .setCommandId("cmd-cancel-3")
                    .build());

            assertEquals(0, manager.getPendingHumanTasks().size());
            assertEquals("CANCELLED", journal.getExecution(capExec).phase);
            assertEquals("CANCELLED", lastResolvedPhase.get());
            assertFalse(resolvedCount.get() < 3);
        } finally {
            shutdownManager(manager);
        }
    }
}
