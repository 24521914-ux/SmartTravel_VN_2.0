package vn.smarttravel.trip.itinerary.service;
import vn.smarttravel.trip.itinerary.repository.TripStore;
import vn.smarttravel.trip.itinerary.client.*;
import vn.smarttravel.trip.shared.web.DomainValidationException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Pattern;
import static vn.smarttravel.trip.itinerary.repository.SqlStatements.*;
import static vn.smarttravel.trip.shared.web.ApiValues.*;

@Service
@Transactional
public class TripService {
    private static final Set<String> ALLOWED_TRANSPORT_MODES = Set.of("DRIVE","MOTORBIKE","BICYCLE","WALK","SELF_MANAGED");
    private static final Set<String> ALLOWED_TRANSFER_MODES = Set.of("WALK","DRIVE","MOTORBIKE","BICYCLE");
    private static final Set<String> ALLOWED_ACTIVITY_TYPES = Set.of("VISIT","BREAKFAST","LUNCH","DINNER","CAFE","STAY");
    private static final Pattern TIME_PATTERN = Pattern.compile("^([01][0-9]|2[0-3]):[0-5][0-9]$");
    private final ScheduleEvaluator scheduleEvaluator = new ScheduleEvaluator();
    private final DayRouteOptimizer routeOptimizer = new DayRouteOptimizer(scheduleEvaluator);
    private final TripStore s;
    private final CatalogAdapter catalog;
    private final RoutingAdapter routing;
    private final DayTravelService travel;
    private final org.springframework.transaction.support.TransactionTemplate transaction;
    private final org.springframework.transaction.support.TransactionTemplate readOnlyTransaction;
    public Map<String,Object> paginate(Map<String,Object>page,int limit,String cursor){return s.paginate(page,limit,cursor);}
    public TripService(TripStore s,CatalogAdapter catalog,RoutingAdapter routing,DayTravelService travel,org.springframework.transaction.PlatformTransactionManager manager) {this.s=s;this.catalog=catalog;this.routing=routing;this.travel=travel;this.transaction=new org.springframework.transaction.support.TransactionTemplate(manager);this.readOnlyTransaction=new org.springframework.transaction.support.TransactionTemplate(manager);this.readOnlyTransaction.setReadOnly(true);}
    @Transactional(readOnly=true) public Object interactionsSnapshot(){return s.interactionsSnapshot();}
    @Transactional(readOnly=true) public List<String> warnings(UUID trip,UUID user){s.owner(trip,user,false);return s.warnings(trip);}
    @Transactional(readOnly=true) public List<String> tripWarnings(UUID trip){return s.warnings(trip);}
    @Transactional(readOnly=true) public Map<String,Object> list(UUID user,int limit,String cursor) {
        s.guardUser(user,false);require(limit>0&&limit<=100,400,"INVALID_LIMIT");UUID after=cursor==null?new UUID(0,0):id(cursor);
        var rows=s.queryForList(SELECT_TRIPS_14,user,after,limit+1);
        var result=s.page(rows.stream().limit(limit).map(s::tripResponse).toList(),1);
        if(rows.size()>limit)result.put("next_cursor",rows.get(limit-1).get("trip_id").toString());return result;
    }
    public Map<String,Object> create(UUID user,Map<String,Object>b) {
        if(b.containsKey("days")&&b.get("days")!=null){
            return create(user,null,b);
        }
        String defaultMode=b.containsKey("default_transport_mode")?Objects.toString(b.get("default_transport_mode"),""):"MOTORBIKE";
        var candidate=new LinkedHashMap<>(b);
        candidate.put("default_transport_mode",defaultMode);
        validateTrip(candidate);
        String tripName=text(b,"name",1024);
        LocalDate start=date(b.get("start_date")),end=date(b.get("end_date"));
        Object budget=b.getOrDefault("budget",0);
        s.guardUser(user,true);
        UUID trip=UUID.randomUUID();
        s.update(INSERT_TRIPS_17,trip,user,tripName,start,end,budget,defaultMode);
        int dayNo=1;
        for(LocalDate d=start;!d.isAfter(end);d=d.plusDays(1))s.update(INSERT_TRIP_DAY_WITH_NO,UUID.randomUUID(),trip,d,dayNo++,"08:00");
        s.event(trip,1,"trip.changed.v1",map("trip_id",trip,"user_id",user,"change_kind","CREATED","version",1));
        return get(trip,user);
    }
    @Transactional(propagation=Propagation.NOT_SUPPORTED)
    public Map<String,Object> create(UUID user,String idempotencyKey,Map<String,Object>b) {
        String normalizedKey=null;
        if(idempotencyKey!=null&&!idempotencyKey.isBlank()){
            require(idempotencyKey.length()<=160,400,"INVALID_IDEMPOTENCY_KEY");
            normalizedKey=idempotencyKey;
        }
        String defaultMode=b.containsKey("default_transport_mode")?Objects.toString(b.get("default_transport_mode"),""):"MOTORBIKE";
        var candidate=new LinkedHashMap<>(b);
        candidate.put("default_transport_mode",defaultMode);
        validateTrip(candidate);
        String tripName=text(b,"name",1024);
        LocalDate start=date(b.get("start_date")),end=date(b.get("end_date"));
        Object budget=b.getOrDefault("budget",0);

        boolean hasDays=b.containsKey("days")&&b.get("days")!=null;
        List<Map<String,Object>> parsedDays=new ArrayList<>();
        Map<LocalDate,String> customDayStartTimes=new HashMap<>();
        Set<UUID> requestedPlaceIds=new LinkedHashSet<>();
        if(hasDays){
            require(b.get("days") instanceof List<?>,400,"INVALID_DAYS");
            var rawDays=(List<?>)b.get("days");
            require(rawDays.size()<=60,422,"TRIP_DURATION_EXCEEDED");
            Set<LocalDate> seenDates=new HashSet<>();
            int totalSeedItems=0;
            for(Object rawDayObj:rawDays){
                require(rawDayObj instanceof Map<?,?>,400,"INVALID_DAYS");
                @SuppressWarnings("unchecked") var rawDay=(Map<String,Object>)rawDayObj;
                LocalDate dayDate;
                if(rawDay.get("date")!=null){
                    dayDate=date(rawDay.get("date"));
                } else if(rawDay.get("day_offset")!=null){
                    long offset=number(rawDay.get("day_offset"));
                    require(offset>=0&&offset<60,400,"INVALID_DAY_OFFSET");
                    dayDate=start.plusDays(offset);
                } else {
                    throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,"INVALID_DAY_DATE");
                }
                require(!dayDate.isBefore(start)&&!dayDate.isAfter(end),422,"OUTSIDE_TRIP_DATES");
                require(seenDates.add(dayDate),422,"DUPLICATE_DAY_DATE");
                String startTime=rawDay.containsKey("start_time")&&rawDay.get("start_time")!=null
                    ?validateTime(rawDay.get("start_time"),false,"INVALID_START_TIME")
                    :"08:00";
                customDayStartTimes.put(dayDate,startTime);
                List<Map<String,Object>> parsedItems=new ArrayList<>();
                Object rawItemsObj=rawDay.get("items");
                if(rawItemsObj!=null){
                    require(rawItemsObj instanceof List<?>,400,"INVALID_DAY_ITEMS");
                    var rawItems=(List<?>)rawItemsObj;
                    require(rawItems.size()<=100,400,"TOO_MANY_ITEMS");
                    totalSeedItems+=rawItems.size();
                    require(totalSeedItems<=500,400,"TOO_MANY_ITEMS");
                    for(Object rawItemObj:rawItems){
                        require(rawItemObj instanceof Map<?,?>,400,"INVALID_DAY_ITEMS");
                        @SuppressWarnings("unchecked") var rawItem=(Map<String,Object>)rawItemObj;
                        UUID placeId=id(rawItem.get("place_id"));
                        long duration=rawItem.containsKey("duration_minutes")&&rawItem.get("duration_minutes")!=null
                            ?number(rawItem.get("duration_minutes")):60L;
                        require(duration>=0&&duration<=1440,400,"INVALID_DURATION");
                        String plannedStart=rawItem.containsKey("planned_start")
                            ?validateTime(rawItem.get("planned_start"),true,"INVALID_PLANNED_START"):null;
                        String activityType=rawItem.containsKey("activity_type")&&rawItem.get("activity_type")!=null
                            ?Objects.toString(rawItem.get("activity_type"),""):"VISIT";
                        require(ALLOWED_ACTIVITY_TYPES.contains(activityType),400,"INVALID_ACTIVITY_TYPE");
                        String noteVal=rawItem.containsKey("note")&&rawItem.get("note")!=null
                            ?optionalNote(rawItem,"note",1024):"";
                        requestedPlaceIds.add(placeId);
                        parsedItems.add(map("place_id",placeId,"duration_minutes",duration,"planned_start",plannedStart,"activity_type",activityType,"note",noteVal));
                    }
                }
                parsedDays.add(map("date",dayDate,"items",parsedItems));
            }
        }

        final String key=normalizedKey;
        final String scope="create-trip";
        final String bodyHash=hash(s.encode(b));
        if(key!=null){
            var replay=readOnlyTransaction.execute(status->{
                s.guardUser(user,false);
                var records=s.queryForList(SELECT_IDEMPOTENCY_RECORDS_38,scope,user.toString(),key);
                if(records.isEmpty())return null;
                require(bodyHash.equals(records.getFirst().get("request_hash")),409,"IDEMPOTENCY_CONFLICT");
                return s.decode(records.getFirst().get("response_body"));
            });
            if(replay!=null)return replay;
        }

        // Fetch all unique places outside the DB transaction in chunks of 15.
        Map<UUID,Map<String,Object>> catalogPlaces=requestedPlaceIds.isEmpty()
            ?Map.of()
            :catalog.placesBatch(new ArrayList<>(requestedPlaceIds));

        return transaction.execute(status->{
            s.guardUser(user,true);
            if(key!=null){
                var records=s.queryForList(SELECT_IDEMPOTENCY_RECORDS_38,scope,user.toString(),key);
                if(!records.isEmpty()){
                    require(bodyHash.equals(records.getFirst().get("request_hash")),409,"IDEMPOTENCY_CONFLICT");
                    return s.decode(records.getFirst().get("response_body"));
                }
            }
            UUID trip=UUID.randomUUID();
            s.update(INSERT_TRIPS_17,trip,user,tripName,start,end,budget,defaultMode);
            int dayNo=1;
            Map<LocalDate,UUID> dayIdByDate=new HashMap<>();
            for(LocalDate d=start;!d.isAfter(end);d=d.plusDays(1)){
                UUID dayId=UUID.randomUUID();
                dayIdByDate.put(d,dayId);
                s.update(INSERT_TRIP_DAY_WITH_NO,dayId,trip,d,dayNo++,customDayStartTimes.getOrDefault(d,"08:00"));
            }
            int requestedCount=0;
            int addedCount=0;
            List<Map<String,Object>> skippedPlaces=new ArrayList<>();
            if(hasDays){
                Set<UUID> snapshotted=new HashSet<>();
                for(var pd:parsedDays){
                    UUID dayId=dayIdByDate.get((LocalDate)pd.get("date"));
                    @SuppressWarnings("unchecked") var seedItems=(List<Map<String,Object>>)pd.get("items");
                    for(var itemData:seedItems){
                        requestedCount++;
                        UUID placeId=(UUID)itemData.get("place_id");
                        String noteVal=Objects.toString(itemData.get("note"),"");
                        var place=catalogPlaces.get(placeId);
                        if(place==null){
                            skippedPlaces.add(map("place_id",placeId.toString(),"name",noteVal));
                            continue;
                        }
                        if(snapshotted.add(placeId)){
                            s.update(INSERT_PLACE_SNAPSHOTS_36,trip,placeId,place.get("name"),place.getOrDefault("address",""),place.get("latitude"),place.get("longitude"),s.encode(place.getOrDefault("opening_hours",List.of())),number(place.get("source_version")),place.get("price"),s.encode(place));
                        }
                        UUID itemId=UUID.randomUUID();
                        s.update(INSERT_ITINERARY_ITEMS_39,itemId,trip,dayId,placeId,number(itemData.get("duration_minutes")),noteVal,false,place.get("price"),"MANUAL",null,itemData.get("planned_start"),itemData.get("activity_type"),trip,dayId);
                        s.event(trip,1,"trip.item.added.v1",map("item_id",itemId,"trip_id",trip,"user_id",user,"place_id",placeId,"recommendation_request_id",null));
                        addedCount++;
                    }
                }
                travel.synchronizeTrip(trip);
            }
            s.event(trip,1,"trip.changed.v1",map("trip_id",trip,"user_id",user,"change_kind","CREATED","version",1));
            var response=new LinkedHashMap<>(s.tripResponse(s.owner(trip,user,false)));
            if(hasDays){
                response.put("requested_count",requestedCount);
                response.put("added_count",addedCount);
                response.put("skipped_places",skippedPlaces);
            }
            if(key!=null){
                s.update(DELETE_IDEMPOTENCY_RECORDS_40,scope,user.toString(),key);
                s.update(INSERT_IDEMPOTENCY_RECORDS_41,scope,user.toString(),key,bodyHash,s.encode(response));
            }
            return response;
        });
    }
    private void validateTrip(Map<String,Object>b) {
        require("Asia/Ho_Chi_Minh".equals(b.get("timezone"))&&"VND".equals(b.get("currency")),400,"INVALID_TIMEZONE_CURRENCY");
        LocalDate start=date(b.get("start_date")),end=date(b.get("end_date"));
        require(!end.isBefore(start),422,"INVALID_DATE_RANGE");
        require(ChronoUnit.DAYS.between(start,end)+1<=60,422,"TRIP_DURATION_EXCEEDED");
        if(b.containsKey("budget"))require(Double.parseDouble(b.get("budget").toString())>=0,400,"INVALID_BUDGET");
        if(b.containsKey("default_transport_mode"))require(ALLOWED_TRANSPORT_MODES.contains(Objects.toString(b.get("default_transport_mode"),"")),400,"INVALID_TRANSPORT_MODE");
    }
    private static String validateTime(Object value,boolean nullable,String code) {
        if(value==null){require(nullable,400,code);return null;}
        require(value instanceof String text&&TIME_PATTERN.matcher(text).matches(),400,code);
        return value.toString();
    }
    private static String formatTime(Object value,String fallback) {
        if(value==null)return fallback;
        String raw=value.toString().trim();
        return raw.length()>=5?raw.substring(0,5):fallback;
    }
    private static String optionalNote(Map<String,Object>b,String key,int max) {
        Object v=b.get(key);
        require(v instanceof String&&v.toString().length()<=max,400,"INVALID_"+key);
        return v.toString().strip();
    }
    @Transactional(readOnly=true) public Map<String,Object> get(UUID trip,UUID user) {return s.tripResponse(s.owner(trip,user,false));}
    private boolean renumberDays(UUID trip) {
        var rows=s.queryForList(SELECT_TRIP_DAYS_31,trip);
        boolean changed=false;
        for(int i=0;i<rows.size();i++)if(number(rows.get(i).get("day_no"))!=i+1){changed=true;break;}
        if(changed){s.execute(SET_CONSTRAINTS_45);for(int i=0;i<rows.size();i++)s.update(UPDATE_RENUMBER_TRIP_DAY,i+1,trip,rows.get(i).get("day_id"));}
        return changed;
    }
    private boolean ensureDaysInternal(UUID trip,LocalDate start,LocalDate end) {
        s.execute(SET_CONSTRAINTS_45);
        var existingRows=s.queryForList(SELECT_TRIP_DAYS_31,trip);
        var existingDates=new HashSet<LocalDate>();
        for(var row:existingRows)existingDates.add(date(row.get("local_date")));
        boolean added=false;
        for(LocalDate d=start;!d.isAfter(end);d=d.plusDays(1))if(!existingDates.contains(d)){s.update(INSERT_TRIP_DAYS_32,UUID.randomUUID(),trip,d,"08:00",trip);added=true;}
        renumberDays(trip);
        return added;
    }
    public Map<String,Object> patch(UUID trip,UUID user,String version,Map<String,Object>b) {
        var t=s.owner(trip,user,true);s.expected(t,version);var full=s.tripResponse(t);full.putAll(b);validateTrip(full);
        LocalDate oldStart=date(t.get("start_date")),oldEnd=date(t.get("end_date"));
        LocalDate start=date(full.get("start_date")),end=date(full.get("end_date"));
        long oldLen=ChronoUnit.DAYS.between(oldStart,oldEnd)+1;
        long newLen=ChronoUnit.DAYS.between(start,end)+1;
        boolean datesChanged=!oldStart.equals(start)||!oldEnd.equals(end);
        boolean isShift=!oldStart.equals(start)&&oldLen==newLen;
        if(isShift){
            int deltaDays=(int)ChronoUnit.DAYS.between(oldStart,start);
            s.execute(SET_CONSTRAINTS_45);
            s.update(UPDATE_SHIFT_TRIP_DAYS,deltaDays,trip);
            s.update(UPDATE_SHIFT_TRIP_DESTINATIONS,deltaDays,deltaDays,trip);
            ensureDaysInternal(trip,start,end);
        } else if(datesChanged){
            require(s.queryForObject(SELECT_TRIP_DESTINATIONS_19,Long.class,trip,start,end)==0,422,"SEGMENTS_OUTSIDE_DATE_RANGE");
            var outDays=s.queryForList(SELECT_OUT_OF_RANGE_DAYS_WITH_COUNTS,trip,start,end);
            var nonEmptyOut=outDays.stream().filter(d->number(d.get("item_count"))>0).toList();
            if(!nonEmptyOut.isEmpty()){
                Object rawPolicy=b.get("out_of_range_policy");
                String policy=rawPolicy==null?null:rawPolicy.toString();
                if(policy==null){
                    var fieldErrors=new ArrayList<Map<String,String>>();
                    for(var d:nonEmptyOut){
                        String payload=s.encode(map("day_id",d.get("day_id").toString(),"local_date",d.get("local_date").toString(),"day_no",number(d.get("day_no")),"item_count",number(d.get("item_count"))));
                        fieldErrors.add(Map.of("field","out_of_range_day","message",payload));
                    }
                    throw new DomainValidationException(422,"DAYS_CONTAIN_ITEMS",fieldErrors);
                } else if("MOVE_TO_LAST_DAY".equals(policy)){
                    s.execute(SET_CONSTRAINTS_45);
                    var lastRows=s.queryForList(SELECT_TRIP_DAY_BY_DATE,trip,end);
                    UUID lastDay;
                    if(lastRows.isEmpty()){lastDay=UUID.randomUUID();s.update(INSERT_TRIP_DAYS_32,lastDay,trip,end,"08:00",trip);}
                    else lastDay=(UUID)lastRows.getFirst().get("day_id");
                    var existingLast=itemRows(trip,lastDay);
                    for(int i=0;i<existingLast.size();i++)s.update(UPDATE_ITINERARY_ITEMS_46,i,trip,lastDay,existingLast.get(i).get("item_id"));
                    int nextOrder=existingLast.size();
                    var movingItems=s.queryForList(SELECT_ITEMS_IN_OUT_OF_RANGE_DAYS,trip,start,end);
                    for(var row:movingItems)s.update(UPDATE_MOVE_ITEM_TO_DAY,lastDay,nextOrder++,trip,row.get("item_id"));
                    for(var outDay:outDays)s.update(DELETE_TRANSFER_ITEMS_34,trip,outDay.get("day_id"));
                    s.update(DELETE_OUT_OF_RANGE_DAYS,trip,start,end);
                    travel.synchronizeDay(trip,lastDay);
                } else if("DELETE_ITEMS".equals(policy)){
                    require(s.queryForObject(COUNT_LOCKED_ITEMS_OUT_OF_RANGE,Long.class,trip,start,end)==0,422,"ITEM_LOCKED");
                    s.update(DELETE_TRANSFERS_FOR_OUT_OF_RANGE_DAYS,trip,trip,start,end,trip,start,end,trip,start,end);
                    s.update(DELETE_ITEMS_IN_OUT_OF_RANGE_DAYS,trip,trip,start,end);
                    s.update(DELETE_OUT_OF_RANGE_DAYS,trip,start,end);
                } else {
                    require(false,400,"INVALID_OUT_OF_RANGE_POLICY");
                }
            } else if(!outDays.isEmpty()){
                for(var outDay:outDays)s.update(DELETE_TRANSFER_ITEMS_34,trip,outDay.get("day_id"));
                s.update(DELETE_OUT_OF_RANGE_DAYS,trip,start,end);
            }
            ensureDaysInternal(trip,start,end);
        }
        String defaultMode=Objects.toString(full.get("default_transport_mode"),"DRIVE");
        s.update(UPDATE_TRIPS_20,text(full,"name",1024),start,end,full.get("budget"),defaultMode,trip);s.changed(trip,user,"UPDATED");return get(trip,user);
    }
    public void delete(UUID trip,UUID user,String version) {var t=s.owner(trip,user,true);s.expected(t,version);s.update(UPDATE_TRIPS_21,trip);s.changed(trip,user,"DELETED");}
    public Map<String,Object> state(UUID trip,UUID user,String version,String state) {var t=s.owner(trip,user,true);s.expected(t,version);require(Set.of("DRAFT","PLANNED","COMPLETED","CANCELLED").contains(state),400,"INVALID_STATE");s.update(UPDATE_TRIPS_22,state,trip);s.changed(trip,user,"STATE_CHANGED");return get(trip,user);}
    private void inRange(Map<String,Object>t,LocalDate start,LocalDate end) {require(!end.isBefore(start)&&!start.isBefore(date(t.get("start_date")))&&!end.isAfter(date(t.get("end_date"))),422,"OUTSIDE_TRIP_DATES");}
    private Map<String,Object> segmentResponse(Map<String,Object>r,long v) {return map("segment_id",r.get("trip_destination_id"),"destination_id",r.get("destination_id"),"start_date",r.get("start_date").toString(),"end_date",r.get("end_date").toString(),"version",v);}
    @Transactional(readOnly=true) public Map<String,Object> segments(UUID trip,UUID user,UUID segment) {var t=s.owner(trip,user,false);long v=number(t.get("version"));if(segment!=null)return segmentResponse(s.one(SELECT_TRIP_DESTINATIONS_23,trip,segment),v);return s.page(s.queryForList(SELECT_TRIP_DESTINATIONS_24,trip).stream().map(r->segmentResponse(r,v)).toList(),v);}
    public Map<String,Object> segment(UUID trip,UUID user,UUID segment,String version,Map<String,Object>b) {
        // Shared with destination events, before user/trip locks to avoid the
        // event's destination-to-trip order racing a validated segment insert.
        s.lockDestinations();
        var t=s.owner(trip,user,true);s.expected(t,version);Map<String,Object> old=segment==null?Map.of():s.one(SELECT_TRIP_DESTINATIONS_23,trip,segment);
        UUID dest=id(b.getOrDefault("destination_id",old.get("destination_id")));LocalDate start=date(b.getOrDefault("start_date",old.get("start_date"))),end=date(b.getOrDefault("end_date",old.get("end_date")));inRange(t,start,end);
        require(s.queryForObject(FINAL_REVIEW_SQL_4,Long.class,dest)==0,422,"DESTINATION_UNAVAILABLE");
        var d=catalog.destination(dest);UUID target=segment==null?UUID.randomUUID():segment;
        if(segment==null)s.update(INSERT_TRIP_DESTINATIONS_25,target,trip,dest,d.get("name"),number(d.get("version")),start,end,trip);
        else {require(s.queryForObject(SELECT_TRIP_DAYS_26,Long.class,trip,target,start,end)==0,422,"SEGMENT_HAS_OUTSIDE_DAYS");s.update(UPDATE_TRIP_DESTINATIONS_27,dest,d.get("name"),number(d.get("version")),start,end,trip,target);}
        s.changed(trip,user,"DESTINATION_CHANGED");return segments(trip,user,target);
    }
    public void deleteSegment(UUID trip,UUID user,UUID segment,String version) {var t=s.owner(trip,user,true);s.expected(t,version);s.one(SELECT_TRIP_DESTINATIONS_23,trip,segment);require(s.queryForObject(SELECT_TRIP_DAYS_28,Long.class,trip,segment)==0,422,"SEGMENT_IN_USE");s.update(DELETE_TRIP_DESTINATIONS_29,trip,segment);s.changed(trip,user,"DESTINATION_REMOVED");}
    private Map<String,Object> dayResponse(Map<String,Object>r,long v) {return map("day_id",r.get("day_id"),"date",r.get("local_date").toString(),"start_time",formatTime(r.get("start_time"),"08:00"),"version",v);}
    @Transactional(readOnly=true) public Map<String,Object> days(UUID trip,UUID user,UUID day) {var t=s.owner(trip,user,false);long v=number(t.get("version"));if(day!=null)return dayResponse(s.one(SELECT_TRIP_DAYS_30,trip,day),v);return s.page(s.queryForList(SELECT_TRIP_DAYS_31,trip).stream().map(r->dayResponse(r,v)).toList(),v);}
    public Map<String,Object> day(UUID trip,UUID user,UUID day,String version,Map<String,Object>b) {
        var t=s.owner(trip,user,true);s.expected(t,version);UUID target=day==null?UUID.randomUUID():day;
        if(day==null){
            LocalDate dt=date(b.get("date"));inRange(t,dt,dt);
            String startTime=b.containsKey("start_time")?validateTime(b.get("start_time"),false,"INVALID_START_TIME"):"08:00";
            s.update(INSERT_TRIP_DAYS_32,target,trip,dt,startTime,trip);
        } else {
            var existing=s.one(SELECT_TRIP_DAYS_30,trip,day);
            LocalDate dt=b.containsKey("date")?date(b.get("date")):date(existing.get("local_date"));inRange(t,dt,dt);
            String startTime=b.containsKey("start_time")?validateTime(b.get("start_time"),false,"INVALID_START_TIME"):formatTime(existing.get("start_time"),"08:00");
            s.update(UPDATE_TRIP_DAYS_33,dt,startTime,trip,day);
        }
        renumberDays(trip);
        s.changed(trip,user,"DAY_CHANGED");return days(trip,user,target);
    }
    public Map<String,Object> ensureDays(UUID trip,UUID user,String version) {
        var t=s.owner(trip,user,true);s.expected(t,version);
        String status=Objects.toString(t.get("status"),"");
        if(!"COMPLETED".equals(status)&&!"CANCELLED".equals(status)){
            boolean added=ensureDaysInternal(trip,date(t.get("start_date")),date(t.get("end_date")));
            if(added)s.changed(trip,user,"DAY_CHANGED");
        }
        return days(trip,user,null);
    }
    public void deleteDay(UUID trip,UUID user,UUID day,String version) {var t=s.owner(trip,user,true);s.expected(t,version);s.one(SELECT_TRIP_DAYS_30,trip,day);s.update(DELETE_TRANSFER_ITEMS_34,trip,day);s.update(DELETE_TRIP_DAYS_35,trip,day);renumberDays(trip);s.changed(trip,user,"DAY_REMOVED");}
    public Map<String,Object> clearDayItems(UUID trip,UUID user,UUID day,String version) {
        var t=s.owner(trip,user,true);s.expected(t,version);s.one(SELECT_TRIP_DAYS_30,trip,day);
        require(s.queryForObject(COUNT_LOCKED_ITEMS_IN_DAY,Long.class,trip,day)==0,422,"ITEM_LOCKED");
        s.update(DELETE_TRANSFERS_FOR_DAY_ITEMS,trip,trip,day,trip,day);
        int deleted=s.update(DELETE_ALL_ITEMS_IN_DAY,trip,day);
        travel.synchronizeDay(trip,day);
        long v=s.changed(trip,user,"DAY_ITEMS_CLEARED");
        return map("day_id",day,"deleted_count",deleted,"version",v);
    }
    public Map<String,Object> moveItem(UUID trip,UUID user,UUID item,String version,String key,Map<String,Object>b) {
        var t=s.owner(trip,user,true);require(key!=null&&!key.isBlank()&&key.length()<=160,428,"IDEMPOTENCY_KEY_REQUIRED");
        String hash=hash(s.encode(b));String scope="move-item:"+trip+":"+item;
        var records=s.queryForList(SELECT_IDEMPOTENCY_RECORDS_38,scope,user.toString(),key);
        if(!records.isEmpty()){require(hash.equals(records.getFirst().get("request_hash")),409,"IDEMPOTENCY_CONFLICT");return s.decode(records.getFirst().get("response_body"));}
        s.expected(t,version);
        var old=s.one(SELECT_ITINERARY_ITEMS_47,trip,item);
        UUID sourceDay=(UUID)old.get("day_id");
        UUID targetDay=id(b.get("target_day_id"));
        s.one(SELECT_TRIP_DAYS_30,trip,targetDay);
        require(!Boolean.TRUE.equals(old.get("locked")),422,"ITEM_LOCKED");
        boolean hasPos=b.containsKey("position")&&b.get("position")!=null;
        long rawPos=hasPos?number(b.get("position")):Long.MAX_VALUE;
        if(hasPos)require(rawPos>=0,400,"INVALID_POSITION");
        if(sourceDay.equals(targetDay)&&!hasPos){
            var response=items(trip,user,targetDay,item);
            s.update(DELETE_IDEMPOTENCY_RECORDS_40,scope,user.toString(),key);
            s.update(INSERT_IDEMPOTENCY_RECORD_STATUS,scope,user.toString(),key,hash,200,s.encode(response));
            return response;
        }
        s.execute(SET_CONSTRAINTS_45);
        var rawTarget=itemRows(trip,targetDay);
        var targetWithoutMoved=new ArrayList<Map<String,Object>>();
        var lockedSlots=new LinkedHashMap<Integer,Map<String,Object>>();
        for(int i=0;i<rawTarget.size();i++){
            var row=rawTarget.get(i);
            if(item.equals(row.get("item_id")))continue;
            if(Boolean.TRUE.equals(row.get("locked")))lockedSlots.put(i,row);
            else targetWithoutMoved.add(row);
        }
        int total=targetWithoutMoved.size()+lockedSlots.size()+1;
        @SuppressWarnings("unchecked") Map<String,Object>[] slots=new Map[total];
        for(var entry:lockedSlots.entrySet())slots[Math.min(entry.getKey(),total-1)]=entry.getValue();
        int desired=hasPos?(int)Math.min(rawPos,total-1):total-1;
        int placed=-1;
        for(int i=desired;i<total;i++)if(slots[i]==null){placed=i;break;}
        if(placed<0)for(int i=desired-1;i>=0;i--)if(slots[i]==null){placed=i;break;}
        slots[placed]=old;
        int nextUnlocked=0;
        for(int i=0;i<total;i++)if(slots[i]==null)slots[i]=targetWithoutMoved.get(nextUnlocked++);
        s.update(UPDATE_MOVE_ITEM_TO_DAY,targetDay,placed,trip,item);
        for(int i=0;i<total;i++)s.update(UPDATE_ITINERARY_ITEMS_46,i,trip,targetDay,slots[i].get("item_id"));
        if(!sourceDay.equals(targetDay)){
            var srcRows=itemRows(trip,sourceDay);
            for(int i=0;i<srcRows.size();i++)s.update(UPDATE_ITINERARY_ITEMS_46,i,trip,sourceDay,srcRows.get(i).get("item_id"));
            travel.synchronizeDay(trip,sourceDay);
        }
        travel.synchronizeDay(trip,targetDay);
        s.changed(trip,user,"ITEM_MOVED");
        var response=items(trip,user,targetDay,item);
        s.update(DELETE_IDEMPOTENCY_RECORDS_40,scope,user.toString(),key);
        s.update(INSERT_IDEMPOTENCY_RECORD_STATUS,scope,user.toString(),key,hash,200,s.encode(response));
        return response;
    }
    private void snapshot(UUID trip,UUID place,Map<String,Object>p) {
        // A place snapshot is shared by all visits in one trip. Never let a
        // different visit implicitly refresh the saved content of a locked one.
        require(s.queryForObject(FINAL_REVIEW_SQL_5,Long.class,trip,place)==0,422,"ITEM_LOCKED");
        require(s.queryForObject(FINAL_REVIEW_SQL_6,Long.class,trip,place)==0,422,"COMPLETED_SNAPSHOT_IMMUTABLE");
        s.update(INSERT_PLACE_SNAPSHOTS_36,trip,place,p.get("name"),p.getOrDefault("address",""),p.get("latitude"),p.get("longitude"),s.encode(p.getOrDefault("opening_hours",List.of())),number(p.get("source_version")),p.get("price"),s.encode(p));
        s.update(FINAL_REVIEW_SQL_7,trip,place);
        travel.synchronizeTrip(trip);
    }
    private Map<String,Object> itemResponse(Map<String,Object>r,long v) {
        var snap=s.decode(r.get("catalog_snapshot"));
        if(r.get("unavailable_at")!=null)snap.put("status","ARCHIVED");
        return map("item_id",r.get("item_id"),"place_id",r.get("place_id"),"note",r.get("note"),"duration_minutes",r.get("duration_min"),"planned_start",formatTime(r.get("planned_start"),null),"activity_type",Objects.toString(r.get("activity_type"),"VISIT"),"locked",r.get("locked"),"rank",r.get("sort_order"),"source_version",r.get("source_version"),"snapshot",snap,"version",v);
    }
    private List<Map<String,Object>> itemRows(UUID trip,UUID day) {return s.queryForList(SELECT_ITINERARY_ITEMS_37,trip,day);}
    @Transactional(readOnly=true) public Map<String,Object> items(UUID trip,UUID user,UUID day,UUID item) {var t=s.owner(trip,user,false);s.one(SELECT_TRIP_DAYS_30,trip,day);long v=number(t.get("version"));var rows=itemRows(trip,day);if(item!=null)return itemResponse(rows.stream().filter(r->item.equals(r.get("item_id"))).findFirst().orElseThrow(()->new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND,"NOT_FOUND")),v);return s.page(rows.stream().map(r->itemResponse(r,v)).toList(),v);}
    private List<Map<String,Object>> buildEvalItems(List<Map<String,Object>> rows) {
        List<Map<String,Object>> evalItems=new ArrayList<>(rows.size());
        for(var row:rows){
            var snap=s.decode(row.get("catalog_snapshot"));
            Object hours=snap.get("opening_hours");
            if(!(hours instanceof List<?> list) || list.isEmpty()){
                Object rawSnapshot=row.get("opening_hours_snapshot");
                if(rawSnapshot!=null){
                    var wrapped=s.decode("{\"h\":"+rawSnapshot+"}");
                    hours=wrapped.get("h");
                }
            }
            evalItems.add(map(
                "item_id",row.get("item_id"),
                "rank",row.get("sort_order"),
                "duration_minutes",row.get("duration_min"),
                "planned_start",formatTime(row.get("planned_start"),null),
                "activity_type",Objects.toString(row.get("activity_type"),"VISIT"),
                "locked",Boolean.TRUE.equals(row.get("locked")),
                "opening_hours",hours instanceof List<?>?hours:List.of()
            ));
        }
        return evalItems;
    }
    @Transactional(readOnly=true) public Map<String,Object> schedule(UUID trip,UUID user,UUID day) {
        var t=s.owner(trip,user,false);
        var dayRow=s.one(SELECT_TRIP_DAYS_30,trip,day);
        var rows=itemRows(trip,day);
        var legs=s.orderedTravelLegs(trip,day);
        var evalItems=buildEvalItems(rows);
        var evaluated=scheduleEvaluator.evaluate(day,date(dayRow.get("local_date")),formatTime(dayRow.get("start_time"),"08:00"),evalItems,legs);
        evaluated.put("version",number(t.get("version")));
        return evaluated;
    }
    @Transactional(propagation=Propagation.NOT_SUPPORTED)
    @SuppressWarnings("unchecked")
    public Map<String,Object> optimize(UUID trip,UUID user,UUID day,Map<String,Object> b) {
        boolean keepFirst=Boolean.TRUE.equals(b.get("keep_first"));
        boolean keepLast=Boolean.TRUE.equals(b.get("keep_last"));
        var loaded=readOnlyTransaction.execute(status->{
            var t=s.owner(trip,user,false);
            var dayRow=s.one(SELECT_TRIP_DAYS_30,trip,day);
            var rows=itemRows(trip,day);
            var evalItems=buildEvalItems(rows);
            List<Map<String,Object>> stops=new ArrayList<>(rows.size());
            for(var row:rows)stops.add(map("latitude",row.get("latitude"),"longitude",row.get("longitude")));
            String defaultMode=Objects.toString(t.get("default_transport_mode"),"MOTORBIKE");
            String routingMode="SELF_MANAGED".equals(defaultMode)?"MOTORBIKE":defaultMode;
            return map("date",date(dayRow.get("local_date")),"start_time",formatTime(dayRow.get("start_time"),"08:00"),"items",evalItems,"stops",stops,"mode",routingMode,"version",number(t.get("version")));
        });
        var evalItems=(List<Map<String,Object>>)loaded.get("items");
        require(evalItems.size()<=DayRouteOptimizer.MAX_STOPS,422,"DAY_TOO_LARGE_FOR_OPTIMIZE");
        LocalDate dayDate=(LocalDate)loaded.get("date");
        String startTime=loaded.get("start_time").toString();
        long version=number(loaded.get("version"));
        Map<String,Object> proposal;
        if(evalItems.size()<=1){
            proposal=routeOptimizer.optimize(day,dayDate,startTime,evalItems,new long[evalItems.size()][evalItems.size()],new long[evalItems.size()][evalItems.size()],keepFirst,keepLast,0);
        } else {
            var stops=(List<Map<String,Object>>)loaded.get("stops");
            var matrix=routing.routeMatrix(stops,loaded.get("mode").toString(),user);
            proposal=routeOptimizer.optimize(day,dayDate,startTime,evalItems,matrix.distanceM(),matrix.durationSeconds(),keepFirst,keepLast,matrix.creditsUsed());
        }
        var proposedSchedule=(Map<String,Object>)proposal.get("proposed_schedule");
        if(proposedSchedule!=null)proposedSchedule.put("version",version);
        return proposal;
    }
    public Map<String,Object> addItem(UUID trip,UUID user,UUID day,String version,String key,Map<String,Object>b) {
        var t=s.owner(trip,user,true);require(key!=null&&!key.isBlank()&&key.length()<=160,428,"IDEMPOTENCY_KEY_REQUIRED");
        String hash=hash(s.encode(b));String scope="add-item:"+trip+":"+day;
        var records=s.queryForList(SELECT_IDEMPOTENCY_RECORDS_38,scope,user.toString(),key);
        if(!records.isEmpty()){require(hash.equals(records.getFirst().get("request_hash")),409,"IDEMPOTENCY_CONFLICT");return s.decode(records.getFirst().get("response_body"));}
        s.expected(t,version);s.one(SELECT_TRIP_DAYS_30,trip,day);
        UUID place=id(b.get("place_id"));var p=catalog.place(place);require(number(b.get("duration_minutes"))>=0,400,"INVALID_DURATION");require(b.get("locked") instanceof Boolean,400,"INVALID_LOCKED");
        String plannedStart=b.containsKey("planned_start")?validateTime(b.get("planned_start"),true,"INVALID_PLANNED_START"):null;
        String activityType=b.containsKey("activity_type")?Objects.toString(b.get("activity_type"),""):"VISIT";
        require(ALLOWED_ACTIVITY_TYPES.contains(activityType),400,"INVALID_ACTIVITY_TYPE");
        snapshot(trip,place,p);
        UUID item=UUID.randomUUID();UUID recommendation=b.get("recommendation_request_id")==null?null:id(b.get("recommendation_request_id"));
        s.update(INSERT_ITINERARY_ITEMS_39,item,trip,day,place,number(b.get("duration_minutes")),text(b,"note",1024),b.get("locked"),p.get("price"),recommendation==null?"MANUAL":"BASIC_RECO",recommendation,plannedStart,activityType,trip,day);
        travel.synchronizeDay(trip,day);
        long v=s.changed(trip,user,"ITEM_ADDED");s.event(trip,v,"trip.item.added.v1",map("item_id",item,"trip_id",trip,"user_id",user,"place_id",place,"recommendation_request_id",recommendation));
        var response=items(trip,user,day,item);s.update(DELETE_IDEMPOTENCY_RECORDS_40,scope,user.toString(),key);s.update(INSERT_IDEMPOTENCY_RECORDS_41,scope,user.toString(),key,hash,s.encode(response));return response;
    }
    public static String hash(String text) {try{return HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(text.getBytes(java.nio.charset.StandardCharsets.UTF_8)));}catch(Exception e){throw new IllegalStateException(e);}}
    public Map<String,Object> patchItem(UUID trip,UUID user,UUID day,UUID item,String version,Map<String,Object>b) {var t=s.owner(trip,user,true);s.expected(t,version);var old=s.one(SELECT_ITINERARY_ITEMS_42,trip,day,item);
        require(!Boolean.TRUE.equals(old.get("locked"))||(b.size()==1&&Boolean.FALSE.equals(b.get("locked"))),422,"ITEM_LOCKED");
        UUID place=id(b.getOrDefault("place_id",old.get("place_id")));if(!place.equals(old.get("place_id")))snapshot(trip,place,catalog.place(place));
        long duration=number(b.getOrDefault("duration_minutes",old.get("duration_min")));require(duration>=0,400,"INVALID_DURATION");
        require(!b.containsKey("rank"),422,"USE_ATOMIC_ORDER_ENDPOINT");
        String noteVal=b.containsKey("note")?optionalNote(b,"note",1024):Objects.toString(old.get("note"),"");
        String plannedStart=b.containsKey("planned_start")?validateTime(b.get("planned_start"),true,"INVALID_PLANNED_START"):formatTime(old.get("planned_start"),null);
        String activityType=b.containsKey("activity_type")?Objects.toString(b.get("activity_type"),""):Objects.toString(old.get("activity_type"),"VISIT");
        require(ALLOWED_ACTIVITY_TYPES.contains(activityType),400,"INVALID_ACTIVITY_TYPE");
        s.update(UPDATE_ITINERARY_ITEMS_43,place,noteVal,duration,b.getOrDefault("locked",old.get("locked")),plannedStart,activityType,trip,day,item);
        s.update(FINAL_REVIEW_SQL_8,trip,item);
        travel.synchronizeDay(trip,day);
        s.changed(trip,user,"ITEM_CHANGED");return items(trip,user,day,item);
    }
    public void deleteItem(UUID trip,UUID user,UUID day,UUID item,String version) {var t=s.owner(trip,user,true);s.expected(t,version);var old=s.one(SELECT_ITINERARY_ITEMS_42,trip,day,item);require(!Boolean.TRUE.equals(old.get("locked")),422,"ITEM_LOCKED");s.update(DELETE_ITINERARY_ITEMS_44,trip,day,item);travel.synchronizeDay(trip,day);s.changed(trip,user,"ITEM_REMOVED");}
    public Map<String,Object> order(UUID trip,UUID user,UUID day,String version,List<UUID>ids) {var t=s.owner(trip,user,true);s.expected(t,version);s.one(SELECT_TRIP_DAYS_30,trip,day);var rows=itemRows(trip,day);require(ids.size()<=100&&ids.size()==rows.size()&&new HashSet<>(ids).size()==ids.size()&&new HashSet<>(ids).equals(new HashSet<>(rows.stream().map(r->(UUID)r.get("item_id")).toList())),422,"ORDER_MUST_CONTAIN_ALL_ITEMS");for(var row:rows)if(Boolean.TRUE.equals(row.get("locked")))require(ids.indexOf(row.get("item_id"))==number(row.get("sort_order")),422,"ITEM_LOCKED");s.execute(SET_CONSTRAINTS_45);for(int i=0;i<ids.size();i++)s.update(UPDATE_ITINERARY_ITEMS_46,i,trip,day,ids.get(i));travel.synchronizeDay(trip,day);long v=s.changed(trip,user,"ITEMS_REORDERED");return map("request_id",UUID.randomUUID(),"status","COMPLETED","version",v);}
    public Map<String,Object> refresh(UUID trip,UUID user,String version,List<UUID> ids) {var t=s.owner(trip,user,true);s.expected(t,version);require(!"COMPLETED".equals(t.get("status")),422,"COMPLETED_SNAPSHOT_IMMUTABLE");require(ids.size()<=100,400,"TOO_MANY_ITEMS");for(UUID item:ids){var r=s.one(SELECT_ITINERARY_ITEMS_47,trip,item);require(!Boolean.TRUE.equals(r.get("locked")),422,"ITEM_LOCKED");UUID place=(UUID)r.get("place_id");snapshot(trip,place,catalog.place(place));}long v=s.changed(trip,user,"SNAPSHOTS_REFRESHED");return map("request_id",UUID.randomUUID(),"status","COMPLETED","version",v);}
    @Transactional(readOnly=true) public Map<String,Object> transfers(UUID trip,UUID user,UUID transfer) {var t=s.owner(trip,user,false);long v=number(t.get("version"));if(transfer!=null)return transferResponse(s.one(SELECT_TRANSFER_ITEMS_48,trip,transfer),v);return s.page(s.queryForList(SELECT_TRANSFER_ITEMS_49,trip).stream().map(r->transferResponse(r,v)).toList(),v);}
    private Map<String,Object> transferResponse(Map<String,Object>r,long v) {return map("transfer_id",r.get("transfer_id"),"from_item_id",r.get("from_item_id"),"to_item_id",r.get("to_item_id"),"mode",r.get("transport_mode"),"distance_m",r.get("distance_m"),"duration_seconds",r.get("duration_seconds"),"fallback",r.get("fallback"),"version",v);}
    // Legacy UC14-compatible transfer API: validate and persist in short transactions,
    // with the external request between them. Recheck If-Match after routing.
    @Transactional(propagation=org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    public Map<String,Object> transfer(UUID trip,UUID user,UUID transfer,String version,Map<String,Object>b,boolean estimate) {
        var input=transaction.execute(status->{
            var t=s.owner(trip,user,true);s.expected(t,version);
            var old=transfer==null?Map.<String,Object>of():s.one(SELECT_TRANSFER_ITEMS_48,trip,transfer);
            UUID from=id(b.getOrDefault("from_item_id",old.get("from_item_id"))),to=id(b.getOrDefault("to_item_id",old.get("to_item_id")));
            require(!from.equals(to),422,"SAME_ROUTE_ENDPOINT");
            String mode=Objects.toString(b.getOrDefault("mode",old.get("transport_mode")),"");require(ALLOWED_TRANSFER_MODES.contains(mode),400,"INVALID_MODE");
            return map("from",from,"to",to,"mode",mode,"a",s.one(SELECT_ITINERARY_ITEMS_50,trip,from),"z",s.one(SELECT_ITINERARY_ITEMS_50,trip,to));
        });
        @SuppressWarnings("unchecked") var a=(Map<String,Object>)input.get("a");
        @SuppressWarnings("unchecked") var z=(Map<String,Object>)input.get("z");
        var route=routing.estimate(a,z,input.get("mode").toString());
        return transaction.execute(status->{
            var t=s.owner(trip,user,true);s.expected(t,version);
            UUID target=transfer==null?UUID.randomUUID():transfer;
            if(transfer!=null)s.one(SELECT_TRANSFER_ITEMS_48,trip,transfer);
            if(!estimate){s.update(INSERT_TRANSFER_ITEMS_51,target,trip,input.get("from"),input.get("to"),input.get("mode"),route.get("distance_m"),route.get("duration_seconds"),route.get("fallback"),s.encode(route));s.changed(trip,user,"TRANSFER_CHANGED");return transfers(trip,user,target);}
            return map("transfer_id",target,"from_item_id",input.get("from"),"to_item_id",input.get("to"),"mode",input.get("mode"),"distance_m",route.get("distance_m"),"duration_seconds",route.get("duration_seconds"),"fallback",route.get("fallback"),"version",t.get("version"));
        });
    }
    public void deleteTransfer(UUID trip,UUID user,UUID transfer,String version) {var t=s.owner(trip,user,true);s.expected(t,version);s.one(SELECT_TRANSFER_ITEMS_48,trip,transfer);s.update(DELETE_TRANSFER_ITEMS_52,trip,transfer);s.changed(trip,user,"TRANSFER_REMOVED");}
}
