import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { ClientIp, CurrentUser, RequireRole } from '../auth/decorators.js';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { COVER_MAX_BYTES, EventCoverService } from './event-cover.service.js';
import {
  AvailabilityQueryDto,
  CreateEventDto,
  EVENT_SCOPES,
  EVENT_SORTS,
  EventListQueryDto,
  TransferEventDto,
  UpdateEventDto,
} from './events.dto.js';
import { EventsQueryService } from './events-query.service.js';
import { EventsService } from './events.service.js';

@Controller('events')
export class EventsController {
  constructor(
    private readonly query: EventsQueryService,
    private readonly events: EventsService,
    private readonly covers: EventCoverService,
  ) {}

  @Get()
  list(@CurrentUser() user: User, @Query() query: EventListQueryDto) {
    return this.query.list(user, query);
  }

  /** The list options the UI offers. Served by the API so the client hard-codes nothing. */
  @Get('options')
  options() {
    return {
      scopes: EVENT_SCOPES,
      sorts: [
        { value: EVENT_SORTS[0], label: 'Date' },
        { value: EVENT_SORTS[1], label: 'Title' },
        { value: EVENT_SORTS[2], label: 'Location' },
      ],
      pageSizes: [12, 24, 48],
    };
  }

  /** Is this location free at that time? Used by the form while the organizer types. */
  @RequireRole(Role.ORGANIZER)
  @Get('availability')
  async availability(@Query() q: AvailabilityQueryDto) {
    const conflict = await this.events.findConflict(q.locationId, q.startsAt, q.endsAt, q.excludeId);
    return { available: !conflict, conflict };
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.query.findOne(id, user);
  }

  @RequireRole(Role.ORGANIZER)
  @Post()
  async create(@Body() dto: CreateEventDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    const id = await this.events.create(dto, user, ip);
    return this.query.findOne(id, user);
  }

  @RequireRole(Role.ORGANIZER)
  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEventDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    await this.events.update(id, dto, user, ip);
    return this.query.findOne(id, user);
  }

  @RequireRole(Role.ORGANIZER)
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.events.remove(id, user, ip);
  }

  @RequireRole(Role.ORGANIZER)
  @Post(':id/transfer')
  @HttpCode(200)
  async transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferEventDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    await this.events.transfer(id, dto.toUserId, user, ip);
    return this.query.findOne(id, user);
  }

  @Get(':id/cover')
  @Header('Cache-Control', 'private, max-age=86400')
  async cover(@Param('id', ParseUUIDPipe) id: string) {
    return new StreamableFile(await this.covers.get(id), { type: 'image/webp' });
  }

  @RequireRole(Role.ORGANIZER)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Put(':id/cover')
  @HttpCode(204)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: COVER_MAX_BYTES + 1, files: 1, fields: 0 } }))
  setCover(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: User,
    @ClientIp() ip: string | null,
  ) {
    return this.covers.set(id, file, user, ip);
  }

  @RequireRole(Role.ORGANIZER)
  @Delete(':id/cover')
  @HttpCode(204)
  removeCover(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.covers.remove(id, user, ip);
  }
}
