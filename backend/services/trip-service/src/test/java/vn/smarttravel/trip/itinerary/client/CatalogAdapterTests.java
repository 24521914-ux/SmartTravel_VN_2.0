package vn.smarttravel.trip.itinerary.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.*;

class CatalogAdapterTests {
    @Test void destinationUsesContractCollectionAndOpaqueCursorInsteadOfNonexistentDetailRoute() throws Exception {
        var json=new ObjectMapper();var target=UUID.randomUUID();var queries=new ArrayList<String>();
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/api/v1/destinations",exchange->{
            queries.add(exchange.getRequestURI().toString());
            boolean second=exchange.getRequestURI().getRawQuery().contains("cursor=");
            var body=new LinkedHashMap<String,Object>();
            body.put("items",List.of(Map.of("destination_id",second?target.toString():UUID.randomUUID().toString(),"status","ACTIVE","name","Synthetic destination","version",1)));
            body.put("next_cursor",second?null:"opaque+/= cursor");
            byte[] bytes=json.writeValueAsBytes(body);exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();
        });server.start();
        try {
            var adapter=new CatalogAdapter(json,"http://127.0.0.1:"+server.getAddress().getPort(),"fixture",vn.smarttravel.trip.shared.http.WorkloadTokens.disabled());
            assertThat(adapter.destination(target).get("destination_id")).isEqualTo(target.toString());
            assertThat(queries).hasSize(2);assertThat(queries.getFirst()).isEqualTo("/api/v1/destinations?limit=100");
            assertThat(queries.getLast()).contains("cursor=opaque%2B%2F%3D+cursor");
        } finally { server.stop(0); }
    }
    @Test void missingDestinationAndRepeatedCursorFailClosed() throws Exception {
        var json=new ObjectMapper();var cycle=new java.util.concurrent.atomic.AtomicBoolean();
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/api/v1/destinations",exchange->{
            var body=new LinkedHashMap<String,Object>();body.put("items",List.of());body.put("next_cursor",cycle.get()?"repeat":null);
            byte[] bytes=json.writeValueAsBytes(body);exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();
        });server.start();
        try {
            var adapter=new CatalogAdapter(json,"http://127.0.0.1:"+server.getAddress().getPort(),"fixture",vn.smarttravel.trip.shared.http.WorkloadTokens.disabled());
            assertThatThrownBy(()->adapter.destination(UUID.randomUUID())).isInstanceOfSatisfying(ResponseStatusException.class,e->assertThat(e.getStatusCode().value()).isEqualTo(422));
            cycle.set(true);
            assertThatThrownBy(()->adapter.destination(UUID.randomUUID())).isInstanceOfSatisfying(ResponseStatusException.class,e->assertThat(e.getStatusCode().value()).isEqualTo(503));
        } finally { server.stop(0); }
    }
    @Test void placesBatchChunksBy15AndSkipsUnpublishedOrInvalidRows() throws Exception {
        var json=new ObjectMapper();var chunkSizes=new ArrayList<Integer>();
        List<UUID> ids=new ArrayList<>();for(int i=0;i<18;i++)ids.add(UUID.randomUUID());
        UUID unpublished=ids.get(1),nonVnd=ids.get(2),badCoords=ids.get(3);
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/internal/v1/places/batch",exchange->{
            var req=json.readTree(exchange.getRequestBody());
            var arr=req.path("ids");chunkSizes.add(arr.size());
            var items=new ArrayList<Map<String,Object>>();
            for(var node:arr){
                UUID pid=UUID.fromString(node.asText());
                if(pid.equals(ids.get(0)))continue; // missing
                items.add(Map.of(
                    "place_id",pid.toString(),
                    "name",pid.equals(badCoords)?"Bad":"Valid "+pid,
                    "status",pid.equals(unpublished)?"HIDDEN":"PUBLISHED",
                    "currency",pid.equals(nonVnd)?"USD":"VND",
                    "source_version",1,
                    "latitude",pid.equals(badCoords)?120.0:16.06,
                    "longitude",108.22
                ));
            }
            byte[] bytes=json.writeValueAsBytes(Map.of("items",items,"missing_ids",List.of()));
            exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();
        });server.start();
        try {
            var adapter=new CatalogAdapter(json,"http://127.0.0.1:"+server.getAddress().getPort(),"fixture",vn.smarttravel.trip.shared.http.WorkloadTokens.disabled());
            var found=adapter.placesBatch(ids);
            assertThat(chunkSizes).containsExactly(15,3);
            assertThat(found).hasSize(14).doesNotContainKeys(ids.get(0),unpublished,nonVnd,badCoords);
        } finally { server.stop(0); }
    }
}
